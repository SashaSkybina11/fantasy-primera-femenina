import { AdminActionType, GameweekStatus, MatchResult, PlayerPosition, PlayerRole } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { authenticate, requireAdmin } from "../middleware/auth.js";
import { upload, storeAvatar, removeAvatar } from "../services/image-upload.js";
import { asyncRoute, ApiError } from "../utils/http.js";
import { inTransaction } from "../lib/transaction.js";
import { marketDatesForWeek, marketIsOpen } from "../services/market-schedule.js";
import { audit, calculatePlayerPoints, currentGameweek, recalculateGameweek, synchronizeGameweeks, snapshotGameweek } from "../services/gameweeks.js";

import { applyTeamResults, normalizeGoalkeeperStats } from "../services/player-stats.js";
import { applyPlayerPrices, previewPlayerPrices } from "../services/player-prices.js";
import { createRecoveryCode, decryptRecoveryCode } from "../services/password-recovery.js";
import { transferOwnedPrivateLeagues } from "../services/private-league-ownership.js";

const router = Router();

router.use(authenticate, requireAdmin);

const adminPlayerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  number: z.number().int().min(0).max(999),
  position: z.nativeEnum(PlayerPosition),
  role: z.nativeEnum(PlayerRole),
  price: z.number().int().positive(),
  age: z.number().int().min(0).max(120).nullable(),
  nationality: z.string().trim().max(80).nullable(),
  photoUrl: z.string().trim().max(1000).nullable(),
  clubId: z.string().cuid(),
});

router.get("/players", asyncRoute(async (_request, response) => {
  const [players, clubs] = await Promise.all([
    prisma.player.findMany({ include: { club: true }, orderBy: [{ club: { name: "asc" } }, { name: "asc" }] }),
    prisma.club.findMany({ orderBy: { name: "asc" } }),
  ]);
  response.json({ players, clubs });
}));

router.post("/players", asyncRoute(async (request, response) => {
  const input = adminPlayerSchema.parse(request.body);
  if (!(await prisma.club.findUnique({ where: { id: input.clubId }, select: { id: true } }))) throw new ApiError(404, "Команда не найдена");
  const duplicate = await prisma.player.findUnique({ where: { clubId_number_name: { clubId: input.clubId, number: input.number, name: input.name } }, select: { id: true } });
  if (duplicate) throw new ApiError(409, "Игрок с таким именем и номером уже есть в этой команде");
  const player = await prisma.player.create({ data: input, include: { club: true } });
  response.status(201).json(player);
}));

router.put("/players/:playerId", asyncRoute(async (request, response) => {
  const playerId = z.string().cuid().parse(request.params.playerId);
  const input = adminPlayerSchema.parse(request.body);
  if (!(await prisma.club.findUnique({ where: { id: input.clubId }, select: { id: true } }))) throw new ApiError(404, "Команда не найдена");
  const player = await prisma.player.update({ where: { id: playerId }, data: input, include: { club: true } });
  response.json(player);
}));

router.get("/current-gameweek", asyncRoute(async (_request, response) => {
  await synchronizeGameweeks();
  const selected = await prisma.gameweekControl.findUnique({ where: { id: "default" }, select: { gameweekId: true } });
  const initial = selected ? null : await prisma.gameweek.findUnique({ where: { number: 4 }, select: { id: true } });
  response.json({ gameweekId: selected?.gameweekId ?? initial?.id ?? null });
}));

router.patch("/current-gameweek", asyncRoute(async (request, response) => {
  const { gameweekId } = z.object({ gameweekId: z.string().cuid().nullable() }).parse(request.body);
  if (gameweekId && !(await prisma.gameweek.findUnique({ where: { id: gameweekId }, select: { id: true } }))) throw new ApiError(404, "Тур не найден");
  const saved = await prisma.gameweekControl.upsert({ where: { id: "default" }, create: { id: "default", gameweekId }, update: { gameweekId } });
  response.json({ gameweekId: saved.gameweekId });
}));

router.patch("/market", asyncRoute(async (request, response) => {
  const input = z.object({ gameweekId: z.string().cuid(), mode: z.enum(["AUTO", "OPEN", "CLOSED"]) }).parse(request.body);
  await synchronizeGameweeks();
  const result = await inTransaction(async tx => {
    const now = new Date();
    const current = await currentGameweek(tx, now);
    if (!current || current.id !== input.gameweekId) throw new ApiError(409, "MARKET_STALE");
    if (input.mode === "OPEN" && ["CALCULATING", "COMPLETED"].includes(current.status)) throw new ApiError(409, "MARKET_FINALIZED");
    // Capture eligible squads at the actual admin-controlled market close.
    // The scheduled deadline may have passed while the admin temporarily
    // reopened the market for late weekend purchases.
    if (input.mode === "CLOSED") await snapshotGameweek(tx, current.id, true);
    const updated = await tx.gameweek.update({ where: { id: current.id }, data: { marketOverride: input.mode === "AUTO" ? null : input.mode === "OPEN" } });
    await audit(tx, request.auth!.userId, AdminActionType.MARKET_UPDATED, "Gameweek", current.id, { marketOverride: current.marketOverride }, { marketOverride: updated.marketOverride });
    return { ...updated, marketIsOpen: marketIsOpen(updated, now) };
  });
  response.json(result);
}));

router.patch("/gameweeks/:id/market-schedule", asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  const input = z.object({ marketOpenAt: z.coerce.date(), deadlineAt: z.coerce.date() }).parse(request.body);
  if (input.marketOpenAt >= input.deadlineAt) throw new ApiError(400, "Некорректный диапазон дат рынка");
  const result = await inTransaction(async tx => {
    const gameweek = await tx.gameweek.findUnique({ where: { id } });
    if (!gameweek) throw new ApiError(404, "Тур не найден");
    if (gameweek.status === GameweekStatus.CALCULATING || gameweek.status === GameweekStatus.COMPLETED) throw new ApiError(409, "Нельзя изменить расписание завершённого тура");
    const saved = await tx.gameweek.update({ where: { id }, data: { marketOpenAt: input.marketOpenAt, deadlineAt: input.deadlineAt, endsAt: input.deadlineAt > gameweek.endsAt ? input.deadlineAt : gameweek.endsAt, marketOverride: null } });
    await audit(tx, request.auth!.userId, AdminActionType.MARKET_UPDATED, "Gameweek", id,
      { marketOpenAt: gameweek.marketOpenAt, deadlineAt: gameweek.deadlineAt, marketOverride: gameweek.marketOverride },
      { marketOpenAt: saved.marketOpenAt, deadlineAt: saved.deadlineAt, marketOverride: saved.marketOverride });
    const now = new Date();
    return { ...saved, marketIsOpen: marketIsOpen(saved, now) };
  });
  response.json(result);
}));

router.get("/friend-leagues", asyncRoute(async (_request, response) => {
  response.json(await prisma.privateLeague.findMany({ orderBy: { createdAt: "desc" }, select: {
    id: true, name: true, logoUrl: true, inviteCode: true, createdAt: true,
    owner: { select: { id: true, name: true } }, _count: { select: { members: true } }
  } }));
}));
router.patch("/friend-leagues/:id", upload.single("logo"), asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  const { name } = z.object({ name: z.string().trim().min(3).max(50) }).parse(request.body);
  let logoUrl: string | null = null;
  try {
    if (request.file) logoUrl = await storeAvatar(request.file);
    const current = await prisma.privateLeague.findUnique({ where: { id }, select: { logoUrl: true } });
    if (!current) throw new ApiError(404, "FRIEND_LEAGUE_NOT_FOUND");
    const updated = await prisma.privateLeague.update({ where: { id }, data: { name, ...(logoUrl ? { logoUrl } : {}) }, select: { id: true, name: true, logoUrl: true } });
    if (logoUrl && current.logoUrl) await removeAvatar(current.logoUrl);
    response.json(updated);
  } catch (error) {
    if (logoUrl) await removeAvatar(logoUrl);
    else if (request.file?.filename) await removeAvatar(`/uploads/${request.file.filename}`);
    throw error;
  }
}));
router.delete("/friend-leagues/:id", asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  const result = await inTransaction((tx) => tx.privateLeague.deleteMany({ where: { id } }));
  if (!result.count) throw new ApiError(404, "FRIEND_LEAGUE_NOT_FOUND");
  response.status(204).send();
}));

router.get("/users", asyncRoute(async (_request, response) => {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      instagram: true,
      whatsapp: true,
      contactConsent: true,
      createdAt: true,
      fantasyTeam: { select: { budget: true, _count: { select: { players: true } } } },
      gameweekPoints: { where: { isFinal: true }, select: { totalPoints: true } },
    },
  });
  response.json(users.map(({ fantasyTeam, gameweekPoints, ...user }) => ({ ...user, budget: fantasyTeam?.budget ?? null, playerCount: fantasyTeam?._count.players ?? 0, totalPoints: gameweekPoints.reduce((sum, row) => sum + row.totalPoints, 0) })));
}));

router.get("/recovery-codes", asyncRoute(async (request, response) => {
  const allUsers = await prisma.user.findMany({ select: { id: true } });
  for (const user of allUsers) {
    if (!(await prisma.passwordRecoveryCode.findUnique({ where: { userId: user.id }, select: { id: true } }))) {
      await inTransaction(async tx => {
        const code = await createRecoveryCode(tx, user.id);
        const row = await tx.passwordRecoveryCode.findUniqueOrThrow({ where: { userId: user.id } });
        await tx.passwordRecoveryEvent.create({ data: { userId: user.id, actorId: request.auth!.userId, action: "ADMIN_CODE_GENERATED" } });
        await audit(tx, request.auth!.userId, AdminActionType.RECOVERY_CODE_ADMIN_GENERATED, "PasswordRecoveryCode", row.id, null, { userId: user.id, createdAt: row.createdAt });
        void code;
      });
    }
  }
  const rows = await prisma.passwordRecoveryCode.findMany({ orderBy: { user: { name: "asc" } }, include: { user: { select: { id: true, name: true, email: true, fantasyTeam: { select: { name: true } } } } } });
  response.json(rows.map(({ encryptedCode: _encryptedCode, codeHash: _codeHash, userId: _userId, ...row }) => ({ ...row, user: row.user })));
}));

router.get("/recovery-codes/:userId/reveal", asyncRoute(async (request, response) => {
  const userId = z.string().cuid().parse(request.params.userId);
  const row = await prisma.passwordRecoveryCode.findUnique({ where: { userId } });
  if (!row) throw new ApiError(404, "RECOVERY_INVALID");
  await prisma.passwordRecoveryEvent.create({ data: { userId, actorId: request.auth!.userId, action: "ADMIN_CODE_VIEWED" } });
  response.json({ code: decryptRecoveryCode(row.encryptedCode), status: row.usedAt ? "USED" : row.lockedUntil && row.lockedUntil > new Date() ? "LOCKED" : "ACTIVE" });
}));

router.post("/recovery-codes/:userId/generate", asyncRoute(async (request, response) => {
  const userId = z.string().cuid().parse(request.params.userId);
  const result = await inTransaction(async tx => {
    if (!(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }))) throw new ApiError(404, "RECOVERY_INVALID");
    const old = await tx.passwordRecoveryCode.findUnique({ where: { userId }, select: { id: true, createdAt: true, usedAt: true } });
    const code = await createRecoveryCode(tx, userId);
    const row = await tx.passwordRecoveryCode.findUniqueOrThrow({ where: { userId } });
    await tx.passwordRecoveryEvent.create({ data: { userId, actorId: request.auth!.userId, action: "ADMIN_CODE_GENERATED" } });
    await audit(tx, request.auth!.userId, AdminActionType.RECOVERY_CODE_ADMIN_GENERATED, "PasswordRecoveryCode", row.id, old, { userId, createdAt: row.createdAt });
    return { code, createdAt: row.createdAt, status: "ACTIVE" };
  });
  response.json(result);
}));

router.get("/users/:id", asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  const user = await prisma.user.findUnique({ where: { id }, include: { fantasyTeam: { include: { players: { include: { player: { include: { club: true } } } } } }, gameweekPoints: { include: { gameweek: true }, orderBy: { gameweek: { number: "desc" } } } } });
  if (!user) throw new ApiError(404, "Пользователь не найден");
  const { passwordHash: _passwordHash, ...publicUser } = user;
  response.json(publicUser);
}));

router.post("/users/:id/budget", asyncRoute(async (request, response) => {
  const userId = z.string().cuid().parse(request.params.id);
  const { amount } = z.object({ amount: z.number().int().min(-10000000).max(10000000).refine(value => value !== 0) }).parse(request.body);
  const team = await prisma.fantasyTeam.findUnique({ where: { userId }, select: { id: true, budget: true } });
  if (!team) throw new ApiError(404, "У пользователя нет команды");
  const result = await inTransaction(async tx => {
    const current = await tx.fantasyTeam.findUnique({ where: { id: team.id }, select: { budget: true } });
    if (!current) throw new ApiError(404, "У пользователя нет команды");
    const budget = current.budget + amount;
    if (budget < 0) throw new ApiError(400, "Бюджет не может быть отрицательным");
    const saved = await tx.fantasyTeam.update({ where: { id: team.id }, data: { budget } });
    await audit(tx, request.auth!.userId, AdminActionType.TEAM_BUDGET_ADJUSTED, "FantasyTeam", team.id, { budget: current.budget }, { budget, amount, userId });
    return { budget: saved.budget };
  });
  response.json(result);
}));

const gameweekSchema = z.object({ number: z.number().int().positive(), name: z.string().trim().min(2), startsAt: z.coerce.date(), endsAt: z.coerce.date(), marketOpenAt: z.coerce.date(), deadlineAt: z.coerce.date() });
router.get("/gameweeks", asyncRoute(async (_request, response) => {
  await synchronizeGameweeks();
  response.json(await prisma.gameweek.findMany({ orderBy: { number: "asc" }, include: { winners: { where: { user: { role: "USER" }, gameweek: { status: "COMPLETED" } }, include: { user: { select: { id: true, name: true, email: true, instagram: true, whatsapp: true, contactConsent: true } } } } } }));
}));
router.post("/gameweeks", asyncRoute(async (request, response) => {
  const parsed = gameweekSchema.parse(request.body);
  const input = { ...parsed, ...marketDatesForWeek(parsed.startsAt) };
  if (!(input.marketOpenAt < input.deadlineAt && input.startsAt <= input.endsAt)) throw new ApiError(400, "Некорректный диапазон дат тура");
  response.status(201).json(await prisma.gameweek.create({ data: input }));
}));

router.get("/player-points", asyncRoute(async (request, response) => {
  const gameweekId = z.string().cuid().optional().parse(request.query.gameweekId);
  const players = await prisma.player.findMany({ include: { club: true, priceChanges: { orderBy: { gameweek: { number: "desc" } }, take: 1 }, gameweekStats: { ...(gameweekId ? { where: { gameweekId } } : {}), orderBy: { gameweek: { number: "desc" } }, include: { gameweek: true } } }, orderBy: { name: "asc" } });
  response.json(players.map((player) => {
    const gameweekStats = player.gameweekStats.map((stat) => {
      const cleanSheet = player.position === PlayerPosition.GOALKEEPER && stat.goalsConceded === 0;
      const calculatedPoints = calculatePlayerPoints({ ...stat, cleanSheet, position: player.position });
      return { ...stat, cleanSheet, calculatedPoints, totalPoints: calculatedPoints + stat.adjustmentPoints };
    });
    return { ...player, gameweekStats, lastPriceDelta: player.priceChanges[0]?.priceDelta ?? 0, totalFantasyPoints: gameweekStats.reduce((sum, stat) => sum + stat.totalPoints, 0), lastGameweekPoints: gameweekStats[0]?.totalPoints ?? 0 };
  }));
}));


const statsSchema = z.object({ started: z.boolean(), result: z.nativeEnum(MatchResult), goals: z.number().int().min(0).max(99), yellowCards: z.number().int().min(0).max(9), redCards: z.number().int().min(0).max(9), cleanSheet: z.boolean(), goalsConceded: z.number().int().min(0).max(99).nullable().default(null), adjustmentPoints: z.number().int().min(-100).max(100).optional(), adjustmentReason: z.string().trim().max(500).optional() });
router.put("/gameweeks/:gameweekId/players/:playerId/stats", asyncRoute(async (request, response) => {
  const gameweekId = z.string().cuid().parse(request.params.gameweekId); const playerId = z.string().cuid().parse(request.params.playerId); const parsed = statsSchema.parse(request.body);
  const result = await inTransaction(async (tx) => {
    const [gameweek, player, old] = await Promise.all([tx.gameweek.findUnique({ where: { id: gameweekId } }), tx.player.findUnique({ where: { id: playerId } }), tx.playerGameweekStats.findUnique({ where: { gameweekId_playerId: { gameweekId, playerId } } })]);
    if (!gameweek || !player) throw new ApiError(404, "Тур или игрок не найден");
    if (gameweek.status === GameweekStatus.COMPLETED) throw new ApiError(409, "Сначала повторно откройте завершённый тур");
    const publishedMatch = await tx.matchTeam.findFirst({ where: { gameweekId, clubId: player.clubId, match: { publishedAt: { not: null } } }, select: { id: true } });
    if (publishedMatch && (!old || old.started !== parsed.started || old.result !== parsed.result || old.goals !== parsed.goals || old.yellowCards !== parsed.yellowCards || old.redCards !== parsed.redCards || old.cleanSheet !== parsed.cleanSheet || old.goalsConceded !== parsed.goalsConceded)) throw new ApiError(409, "MATCH_USE_EDITOR");
    const input = { ...parsed, adjustmentPoints: parsed.adjustmentPoints ?? old?.adjustmentPoints ?? 0, adjustmentReason: parsed.adjustmentReason ?? old?.adjustmentReason ?? undefined };
    Object.assign(input, normalizeGoalkeeperStats(player.position, input));
    if (input.adjustmentPoints !== 0 && !input.adjustmentReason) throw new ApiError(400, "Укажите причину корректировки");
    const calculatedPoints = calculatePlayerPoints({ ...input, position: player.position });
    const data = { ...input, calculatedPoints, totalPoints: calculatedPoints + input.adjustmentPoints, adjustedById: input.adjustmentPoints !== 0 ? request.auth!.userId : null, adjustedAt: input.adjustmentPoints !== 0 ? new Date() : null };
    const saved = await tx.playerGameweekStats.upsert({ where: { gameweekId_playerId: { gameweekId, playerId } }, update: data, create: { gameweekId, playerId, ...data } });
    await audit(tx, request.auth!.userId, old?.adjustmentPoints !== input.adjustmentPoints ? AdminActionType.PLAYER_POINTS_ADJUSTED : AdminActionType.PLAYER_STATS_UPDATED, "PlayerGameweekStats", saved.id, old, saved);
    await recalculateGameweek(tx, gameweekId);
    return saved;
  });
  response.json(result);
}));

router.put("/gameweeks/:gameweekId/players/:playerId/points-adjustment", asyncRoute(async (request, response) => {
  const gameweekId = z.string().cuid().parse(request.params.gameweekId);
  const playerId = z.string().cuid().parse(request.params.playerId);
  const input = z.object({
    points: z.number().int().min(-100).max(100),
    reason: z.string().trim().max(500).optional().default(""),
  }).superRefine((value, context) => {
    if (value.points !== 0 && value.reason.length < 3) context.addIssue({ code: z.ZodIssueCode.custom, message: "Укажите причину корректировки (минимум 3 символа)" });
  }).parse(request.body);

  const saved = await inTransaction(async (tx) => {
    const [gameweek, player, old] = await Promise.all([
      tx.gameweek.findUnique({ where: { id: gameweekId } }),
      tx.player.findUnique({ where: { id: playerId } }),
      tx.playerGameweekStats.findUnique({ where: { gameweekId_playerId: { gameweekId, playerId } } }),
    ]);
    if (!gameweek || !player) throw new ApiError(404, "Тур или игрок не найден");
    const points = input.points;
    const data = {
      started: old?.started ?? false,
      result: old?.result ?? MatchResult.LOSS,
      goals: old?.goals ?? 0,
      yellowCards: old?.yellowCards ?? 0,
      redCards: old?.redCards ?? 0,
      cleanSheet: old?.cleanSheet ?? false,
      goalsConceded: old?.goalsConceded ?? null,
      calculatedPoints: old?.calculatedPoints ?? 0,
      adjustmentPoints: points,
      totalPoints: (old?.calculatedPoints ?? 0) + points,
      adjustmentReason: points === 0 ? null : input.reason,
      adjustedById: points === 0 ? null : request.auth!.userId,
      adjustedAt: points === 0 ? null : new Date(),
    };
    const adjustment = await tx.playerGameweekStats.upsert({
      where: { gameweekId_playerId: { gameweekId, playerId } },
      create: { gameweekId, playerId, ...data },
      update: data,
    });
    await audit(tx, request.auth!.userId, AdminActionType.PLAYER_POINTS_ADJUSTED, "PlayerGameweekStats", adjustment.id, old, adjustment);
    await recalculateGameweek(tx, gameweekId);
    return adjustment;
  });
  response.json(saved);
}));

router.post("/gameweeks/:id/complete", asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  const result = await inTransaction(async (tx) => {
    const gameweek = await tx.gameweek.findUnique({ where: { id } }); if (!gameweek) throw new ApiError(404, "Тур не найден");
    const [matchCount, expectedMatchCount, unpublishedCount] = await Promise.all([
      tx.match.count({ where: { gameweekId: id } }),
      tx.club.count().then(count => Math.floor(count / 2)),
      tx.match.count({ where: { gameweekId: id, publishedAt: null } }),
    ]);
    if (expectedMatchCount === 0 || matchCount !== expectedMatchCount || unpublishedCount > 0) throw new ApiError(409, "MATCH_UNPUBLISHED");
    const oldWinners = await tx.gameweekWinner.findMany({ where: { gameweekId: id } });
    // Capture any eligible squads created after the first match was published.
    await snapshotGameweek(tx, id);
    await tx.gameweek.update({ where: { id }, data: { status: GameweekStatus.COMPLETED } });
    await recalculateGameweek(tx, id);
    const leaders = await tx.userGameweekPoints.findMany({ where: { gameweekId: id, rank: 1, user: { role: "USER" } } });
    const saved = await tx.gameweek.update({ where: { id }, data: { status: GameweekStatus.COMPLETED, completedAt: gameweek.completedAt ?? new Date() } });
    await audit(tx, request.auth!.userId, AdminActionType.GAMEWEEK_COMPLETED, "Gameweek", id, gameweek, saved);
    if (JSON.stringify(oldWinners.map((w) => w.userId).sort()) !== JSON.stringify(leaders.map((w) => w.userId).sort())) await audit(tx, request.auth!.userId, AdminActionType.WINNERS_CHANGED, "Gameweek", id, oldWinners, leaders);
    return saved;
  }); response.json(result);
}));

router.post("/gameweeks/:id/reopen", asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  const result = await inTransaction(async (tx) => { const old = await tx.gameweek.findUnique({ where: { id } }); if (!old) throw new ApiError(404, "Тур не найден"); if (old.status !== GameweekStatus.COMPLETED) throw new ApiError(409, "Тур не завершён"); await tx.userGameweekPoints.updateMany({ where: { gameweekId: id }, data: { isFinal: false } }); const saved = await tx.gameweek.update({ where: { id }, data: { status: GameweekStatus.CALCULATING, completedAt: null } }); await audit(tx, request.auth!.userId, AdminActionType.GAMEWEEK_REOPENED, "Gameweek", id, old, saved); return saved; }); response.json(result);
}));

router.post("/gameweeks/:id/recalculate", asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  const result = await inTransaction(async tx => {
    const week = await tx.gameweek.findUnique({ where: { id } });
    if (!week) throw new ApiError(404, "Тур не найден");
    if (week.deadlineAt > new Date()) throw new ApiError(409, "GAMEWEEK_NOT_LOCKED");
    await snapshotGameweek(tx, id);
    const rows = await recalculateGameweek(tx, id);
    await audit(tx, request.auth!.userId, AdminActionType.PLAYER_STATS_UPDATED, "Gameweek", id, null, { recalculatedUsers: rows.length });
    return { recalculatedUsers: rows.length };
  });
  response.json(result);
}));

router.post("/gameweeks/:gameweekId/users/:userId/adjustments", asyncRoute(async (request, response) => {
  const gameweekId = z.string().cuid().parse(request.params.gameweekId); const userId = z.string().cuid().parse(request.params.userId);
  const input = z.object({ points: z.number().int().min(-1000).max(1000).refine((value) => value !== 0), reason: z.string().trim().min(3).max(500) }).parse(request.body);
  const saved = await inTransaction(async (tx) => {
    const [gameweek, user] = await Promise.all([tx.gameweek.findUnique({ where: { id: gameweekId } }), tx.user.findUnique({ where: { id: userId } })]);
    if (!gameweek || !user) throw new ApiError(404, "Тур или пользователь не найден");
    const adjustment = await tx.userPointAdjustment.create({ data: { gameweekId, userId, adminId: request.auth!.userId, ...input } });
    await audit(tx, request.auth!.userId, AdminActionType.PLAYER_POINTS_ADJUSTED, "UserPointAdjustment", adjustment.id, null, adjustment);
    await recalculateGameweek(tx, gameweekId); return adjustment;
  });
  response.status(201).json(saved);
}));

router.get("/winners", asyncRoute(async (_request, response) => response.json(await prisma.gameweekWinner.findMany({ where: { user: { role: "USER" }, gameweek: { status: "COMPLETED" } }, orderBy: { gameweek: { number: "desc" } }, include: { gameweek: true, user: { select: { id: true, name: true, email: true, instagram: true, whatsapp: true, contactConsent: true } } } }))));

router.get("/audit-log", asyncRoute(async (_request, response) => response.json(await prisma.adminAuditLog.findMany({ take: 200, orderBy: { createdAt: "desc" }, include: { admin: { select: { id: true, name: true } } } }))));

router.delete("/users/:id", asyncRoute(async (request, response) => {
  const id = z.string().cuid().parse(request.params.id);
  if (id === request.auth!.userId) throw new ApiError(400, "Нельзя удалить собственный аккаунт администратора");
  const deleted = await inTransaction(async tx => {
    const user = await tx.user.findUnique({ where: { id }, select: { avatarUrl: true } });
    if (!user) throw new ApiError(404, "Пользователь не найден");
    await transferOwnedPrivateLeagues(tx, id);
    await tx.gameweekWinner.deleteMany({ where: { userId: id } });
    await tx.user.delete({ where: { id } });
    return user;
  });
  await removeAvatar(deleted.avatarUrl);
  response.status(204).send();
}));


router.put("/gameweeks/:gameweekId/team-results", asyncRoute(async (request, response) => {
  const gameweekId = z.string().cuid().parse(request.params.gameweekId);
  const { results } = z.object({ results: z.array(z.object({ clubId: z.string().cuid(), result: z.nativeEnum(MatchResult) })).min(1).max(16) }).parse(request.body);
  if (new Set(results.map(row => row.clubId)).size !== results.length) throw new ApiError(400, "Некорректные данные");
  await inTransaction(tx => applyTeamResults(tx, gameweekId, results, request.auth!.userId));
  response.json({ ok: true });
}));

router.get("/gameweeks/:gameweekId/player-prices", asyncRoute(async (request, response) => {
  const gameweekId = z.string().cuid().parse(request.params.gameweekId);
  response.json(await inTransaction(tx => previewPlayerPrices(tx, gameweekId)));
}));
router.post("/gameweeks/:gameweekId/player-prices", asyncRoute(async (request, response) => {
  const gameweekId = z.string().cuid().parse(request.params.gameweekId);
  const { revision } = z.object({ revision: z.string().length(64) }).parse(request.body);
  response.json(await inTransaction(tx => applyPlayerPrices(tx, gameweekId, revision)));
}));

export default router;
