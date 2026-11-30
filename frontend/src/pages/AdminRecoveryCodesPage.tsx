import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { GoArrowLeft } from "react-icons/go";
import toast from "react-hot-toast";
import { Link, Navigate } from "react-router-dom";
import { Loader } from "../components/Loader";
import { useAuth } from "../contexts/AuthContext";
import { useLocale } from "../contexts/LocaleContext";
import { api } from "../services/api";

export function AdminRecoveryCodesPage() {
  const { user } = useAuth();
  const { locale, t } = useLocale();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [visibleCodes, setVisibleCodes] = useState<Record<string, string>>({});
  const codes = useQuery({ queryKey: ["admin-recovery-codes"], queryFn: api.adminRecoveryCodes, enabled: user?.role === "ADMIN" });
  if (user?.role !== "ADMIN") return <Navigate to="/" replace />;

  const visibleRows = codes.data?.filter(row => !search || [row.user.name, row.user.email, row.user.fantasyTeam?.name].some(value => value?.toLocaleLowerCase().includes(search.toLocaleLowerCase()))) ?? [];
  const showCode = async (userId: string) => {
    try {
      const result = await api.revealAdminRecoveryCode(userId);
      setVisibleCodes(current => ({ ...current, [userId]: result.code }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("error.generic"));
    }
  };
  const generateCode = async (userId: string) => {
    try {
      const result = await api.generateAdminRecoveryCode(userId);
      setVisibleCodes(current => ({ ...current, [userId]: result.code }));
      await queryClient.invalidateQueries({ queryKey: ["admin-recovery-codes"] });
      toast.success(t("admin.recoveryGenerated"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("error.generic"));
    }
  };
  const copyCode = async (userId: string) => {
    const code = visibleCodes[userId];
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      toast.success(t("admin.recoveryCopied"));
    } catch {
      toast.error(t("error.generic"));
    }
  };
  const dateLocale = locale === "uk" ? "uk-UA" : locale === "en" ? "en-GB" : locale === "pt" ? "pt-PT" : locale === "pt-BR" ? "pt-BR" : "es-ES";

  return <div className="page page--narrow admin-page recovery-codes-page">
    <header className="page-heading">
      <p className="eyebrow">{t("admin.eyebrow")}</p>
      <h1>{t("admin.recoveryCodes")}</h1>
      <p className="muted">{t("admin.recoveryCodesHelp")}</p>
      <Link to="/admin"><GoArrowLeft aria-hidden="true" /> {t("admin.title")}</Link>
    </header>
    <section className="admin-card recovery-admin">
      <div className="admin-card__head"><h2>{t("admin.recoveryCodes")}</h2><span>{codes.data?.length ?? 0}</span></div>
      <div className="recovery-admin__search"><input className="admin-search" type="search" aria-label={t("admin.recoverySearch")} placeholder={t("admin.recoverySearch")} value={search} onChange={event => setSearch(event.target.value)} /></div>
      {codes.isPending && <p className="muted"><Loader label={t("admin.loading")} /></p>}
      {codes.isError && <p className="state-card state-card--error">{t("error.generic")} <button className="button button--secondary" onClick={() => void codes.refetch()}>{t("matches.retry")}</button></p>}
      {codes.isSuccess && !visibleRows.length && <p className="recovery-admin__empty">{t(search ? "admin.recoveryNoResults" : "admin.recoveryNoUsers")}</p>}
      {visibleRows.map(row => <article className="admin-user recovery-admin__row" key={row.user.id}>
        <div className="recovery-admin__identity">
          <strong>{row.user.fantasyTeam?.name ?? row.user.name}</strong>
          <small>{row.user.name}</small>
          <small className="recovery-admin__email">{row.user.email}</small>
          <small>{t("admin.recoveryCreated")}: {new Intl.DateTimeFormat(dateLocale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(row.createdAt))}</small>
          <small>{t("admin.recoveryStatus")}: <b className={row.usedAt ? "recovery-status recovery-status--used" : row.lockedUntil && new Date(row.lockedUntil) > new Date() ? "recovery-status recovery-status--locked" : "recovery-status"}>{row.usedAt ? t("admin.recoveryUsed") : row.lockedUntil && new Date(row.lockedUntil) > new Date() ? t("admin.recoveryLocked") : t("admin.recoveryActive")}</b></small>
          {visibleCodes[row.user.id] && <code className="recovery-code-value">{visibleCodes[row.user.id]}</code>}
        </div>
        <div className="recovery-admin__actions">
          <button type="button" className="button button--secondary" onClick={() => void showCode(row.user.id)}>{t("admin.recoveryShow")}</button>
          <button type="button" className="button button--secondary" disabled={!visibleCodes[row.user.id]} onClick={() => void copyCode(row.user.id)}>{t("admin.recoveryCopy")}</button>
          <button type="button" className="button" onClick={() => void generateCode(row.user.id)}>{t("admin.recoveryGenerate")}</button>
        </div>
      </article>)}
    </section>
  </div>;
}
