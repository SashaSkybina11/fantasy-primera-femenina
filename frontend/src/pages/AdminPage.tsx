import { GoArrowRight } from "react-icons/go";
import { Loader } from "../components/Loader";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import toast from "react-hot-toast";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { useLocale } from "../contexts/LocaleContext";
import { api, formatEuro } from "../services/api";

export function AdminPage() {
  const { user } = useAuth();
  const { locale, t } = useLocale();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [budgetAmounts, setBudgetAmounts] = useState<Record<string, string>>({});
  const [recoverySearch, setRecoverySearch] = useState("");
  const [visibleCodes, setVisibleCodes] = useState<Record<string, string>>({});
  const users = useQuery({
    queryKey: ["admin-users"],
    queryFn: api.adminUsers,
    enabled: user?.role === "ADMIN",
  });
  const recoveryCodes = useQuery({ queryKey: ["admin-recovery-codes"], queryFn: api.adminRecoveryCodes, enabled: user?.role === "ADMIN" });
  const revealCode = async (userId: string) => {
    try { const result = await api.revealAdminRecoveryCode(userId); setVisibleCodes(current => ({ ...current, [userId]: result.code })); }
    catch (error) { toast.error(error instanceof Error ? error.message : t("error.generic")); }
  };
  const generateCode = async (userId: string) => {
    try { const result = await api.generateAdminRecoveryCode(userId); setVisibleCodes(current => ({ ...current, [userId]: result.code })); await queryClient.invalidateQueries({ queryKey: ["admin-recovery-codes"] }); toast.success(t("admin.recoveryGenerated")); }
    catch (error) { toast.error(error instanceof Error ? error.message : t("error.generic")); }
  };
  const weeks = useQuery({ queryKey: ["admin-gameweeks"], queryFn: api.adminGameweeks, enabled: user?.role === "ADMIN" });
  const selectedWeek = useQuery({ queryKey: ["admin-current-gameweek"], queryFn: api.adminCurrentGameweek, enabled: user?.role === "ADMIN" });
  const setCurrentWeek = useMutation({
    mutationFn: api.setCurrentGameweek,
    onSuccess: (result) => {
      queryClient.setQueryData(["admin-current-gameweek"], result);
      void queryClient.invalidateQueries({ queryKey: ["current-gameweek"] });
      toast.success(t("admin.currentGameweekSaved"));
    },
    onError: (error) => toast.error(error.message),
  });
  const removeUser = useMutation({
    mutationFn: api.deleteAdminUser,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin-users"] });
      toast.success(t("admin.userDeleted"));
    },
    onError: (error) => toast.error(error.message),
  });
  const adjustBudget = useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: number }) => api.adjustAdminUserBudget(id, amount),
    onSuccess: (result, variables) => {
      queryClient.setQueryData<import("../types").AdminUser[]>(["admin-users"], current => current?.map(member => member.id === variables.id ? { ...member, budget: result.budget } : member));
      setBudgetAmounts(current => ({ ...current, [variables.id]: "" }));
      toast.success(t("admin.budgetUpdated"));
    },
    onError: (error) => toast.error(error.message),
  });
  if (user?.role !== "ADMIN") return <Navigate to="/" replace />;
  const filtered =
    users.data?.filter(
      (member) =>
        !search ||
        [member.name, member.email, member.instagram, member.whatsapp].some(
          (value) => value?.toLowerCase().includes(search.toLowerCase()),
        ),
    ) ?? [];
  return (
    <div className="page page--narrow admin-page">
      <header className="page-heading">
        <p className="eyebrow">{t("admin.eyebrow")}</p>
        <h1>{t("admin.title")}</h1>
        <p className="muted">{t("admin.description")}</p>
        <Link to="/admin/friend-leagues">{t("adminLeagues.title")} <GoArrowRight className="ui-arrow" aria-hidden="true" /></Link>
        <Link to="/admin/player-prices">{t("prices.title")} <GoArrowRight className="ui-arrow" aria-hidden="true" /></Link>
        <Link to="/admin/players">{t("adminPlayers.title")} <GoArrowRight className="ui-arrow" aria-hidden="true" /></Link>
        <Link to="/admin/matches">{t("matches.admin")} <GoArrowRight className="ui-arrow" aria-hidden="true" /></Link>
        <Link to="/admin/postponed-matches">{t("matches.postponedAdmin")} <GoArrowRight className="ui-arrow" aria-hidden="true" /></Link>
        <Link to="/admin/player-points">{t("admin.playerPointsLink")} <GoArrowRight className="ui-arrow" aria-hidden="true" /></Link>
      </header>
      <section className="admin-card">
        <div className="admin-card__head"><h2>{t("admin.currentGameweek")}</h2></div>
        <p className="muted">{t("admin.currentGameweekHelp")}</p>
        <select aria-label={t("admin.currentGameweek")} value={selectedWeek.data?.gameweekId ?? ""} disabled={setCurrentWeek.isPending || weeks.isLoading} onChange={event => setCurrentWeek.mutate(event.target.value || null)}>
          <option value="">{t("admin.currentGameweekAuto")}</option>
          {weeks.data?.map(week => <option key={week.id} value={week.id}>{t("gameweek.label", { number: week.number })} · {t(`gameweek.${week.status}`)}</option>)}
        </select>
      </section>
      <section className="admin-card recovery-admin">
        <div className="admin-card__head"><h2>{t("admin.recoveryCodes")}</h2><span>{recoveryCodes.data?.length ?? 0}</span></div>
        <p className="muted recovery-admin__help">{t("admin.recoveryCodesHelp")}</p>
        <input className="admin-search" placeholder={t("admin.recoverySearch")} value={recoverySearch} onChange={event => setRecoverySearch(event.target.value)} />
        {recoveryCodes.isPending && <p className="muted"><Loader label={t("admin.loading")} /></p>}
        {recoveryCodes.isError && <p className="state-card state-card--error">{t("error.generic")} <button className="button button--secondary" onClick={() => void recoveryCodes.refetch()}>{t("matches.retry")}</button></p>}
        {recoveryCodes.data?.filter(row => !recoverySearch || [row.user.name, row.user.email, row.user.fantasyTeam?.name].some(value => value?.toLowerCase().includes(recoverySearch.toLowerCase()))).map(row => <article className="admin-user recovery-admin__row" key={row.user.id}>
          <div><strong>{row.user.fantasyTeam?.name ?? row.user.name}</strong><small>{row.user.name} · {row.user.email}</small><small>{t("admin.recoveryCreated")}: {new Intl.DateTimeFormat(locale === "uk" ? "uk-UA" : locale === "en" ? "en-GB" : "es-ES", { dateStyle: "medium", timeStyle: "short" }).format(new Date(row.createdAt))}</small><small>{t("admin.recoveryStatus")}: {row.usedAt ? t("admin.recoveryUsed") : row.lockedUntil && new Date(row.lockedUntil) > new Date() ? t("admin.recoveryLocked") : t("admin.recoveryActive")}</small>
          {visibleCodes[row.user.id] && <code className="recovery-code-value">{visibleCodes[row.user.id]}</code>}</div>
          <div className="recovery-admin__actions"><button type="button" className="button button--secondary" onClick={() => void revealCode(row.user.id)}>{t("admin.recoveryShow")}</button><button type="button" className="button button--secondary" disabled={!visibleCodes[row.user.id]} onClick={() => { if (visibleCodes[row.user.id]) void navigator.clipboard.writeText(visibleCodes[row.user.id]).then(() => toast.success(t("admin.recoveryCopied"))).catch(() => toast.error(t("error.generic"))); }}>{t("admin.recoveryCopy")}</button><button type="button" className="button" onClick={() => void generateCode(row.user.id)}>{t("admin.recoveryGenerate")}</button></div>
        </article>)}
      </section>
      <section className="admin-card">
        <div className="admin-card__head">
          <h2>{t("admin.users")}</h2>
          <span>{filtered.length}</span>
        </div>
        <input
          className="admin-search"
          placeholder={t("admin.searchPlaceholder")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {users.isLoading && <p className="muted"><Loader label={t("admin.loading")} /></p>}
        {users.isError && (
          <p className="state-card state-card--error">{t("error.generic")}</p>
        )}
        {filtered.map((member) => (
          <article className="admin-user" key={member.id}>
            <div>
              <strong>{member.name}</strong>
              <small>{member.email}</small>
              <small className="admin-user__budget">
                {t("admin.budget")}: {member.budget == null
                  ? t("league.teamNotCreated")
                  : formatEuro(member.budget, locale)}
              </small>
              {member.budget != null && <div className="admin-budget-tools" aria-label={t("admin.adjustBudget")}>
                <div className="admin-budget-tools__quick">
                  {[1000, 5000, 10000].map(amount => <button type="button" className="button button--secondary" key={amount} disabled={adjustBudget.isPending} onClick={() => adjustBudget.mutate({ id: member.id, amount })}>+{formatEuro(amount, locale)}</button>)}
                  <button type="button" className="button button--secondary" disabled={adjustBudget.isPending || member.budget < 1000} onClick={() => adjustBudget.mutate({ id: member.id, amount: -1000 })}>−{formatEuro(1000, locale)}</button>
                </div>
                <form onSubmit={event => { event.preventDefault(); const amount = Number(budgetAmounts[member.id]); if (Number.isSafeInteger(amount) && amount !== 0) adjustBudget.mutate({ id: member.id, amount }); }}>
                  <input type="number" min="-10000000" max="10000000" step="1" inputMode="numeric" aria-label={t("admin.adjustBudgetAmount")} placeholder={t("admin.adjustBudgetAmount")} value={budgetAmounts[member.id] ?? ""} onChange={event => setBudgetAmounts(current => ({ ...current, [member.id]: event.target.value }))} />
                  <button className="button" type="submit" disabled={adjustBudget.isPending || !budgetAmounts[member.id] || Number(budgetAmounts[member.id]) === 0}>{t("admin.applyBudgetChange")}</button>
                </form>
              </div>}
              {member.instagram && (
                <a
                  href={`https://instagram.com/${member.instagram}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  @{member.instagram}
                </a>
              )}
              {member.whatsapp && (
                <a
                  href={`https://wa.me/${member.whatsapp.slice(1)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {member.whatsapp}
                </a>
              )}
              <small>
                {member.totalPoints} {t("common.pointsShort")} ·{" "}
                {t("admin.players", { count: member.playerCount })} ·{" "}
                {new Intl.DateTimeFormat(locale === "uk" ? "uk-UA" : locale === "en" ? "en-GB" : locale === "pt" ? "pt-PT" : locale === "pt-BR" ? "pt-BR" : "es-ES", {
                  dateStyle: "medium",
                }).format(new Date(member.createdAt))}
              </small>
            </div>
            <div>
              <span className="admin-role">
                {member.role === "ADMIN"
                  ? t("admin.roleAdmin")
                  : t("admin.roleUser")}
              </span>
              <small>{t(member.status === "ACTIVE" ? "admin.statusActive" : "admin.statusSuspended")}</small>
              {member.id !== user.id && (
                <button
                  className="text-button text-button--danger"
                  disabled={removeUser.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        t("admin.deleteConfirm", { name: member.name }),
                      )
                    )
                      removeUser.mutate(member.id);
                  }}
                >
                  {t("admin.delete")}
                </button>
              )}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
