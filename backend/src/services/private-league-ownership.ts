import type { Prisma } from "@prisma/client";

export async function transferOwnedPrivateLeagues(tx: Prisma.TransactionClient, userId: string) {
  const leagues = await tx.privateLeague.findMany({
    where: { ownerId: userId },
    select: {
      id: true,
      members: {
        where: { userId: { not: userId }, user: { role: "USER" } },
        orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
        select: { userId: true },
        take: 1,
      },
    },
  });
  for (const league of leagues) {
    const nextOwner = league.members[0];
    if (nextOwner) await tx.privateLeague.update({ where: { id: league.id }, data: { ownerId: nextOwner.userId } });
    else await tx.privateLeague.delete({ where: { id: league.id } });
  }
}
