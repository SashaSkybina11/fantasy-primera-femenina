import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { IoIosFootball } from "react-icons/io";
import { FaInstagram } from "react-icons/fa";
import { MdAlternateEmail } from "react-icons/md";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { PasswordInput } from "../components/PasswordInput";
import { useAuth } from "../contexts/AuthContext";
import { useLocale } from "../contexts/LocaleContext";
import { api } from "../services/api";

export function ForgotPasswordPage() {
  const { user, isLoading } = useAuth();
  const { t } = useLocale();
  const navigate = useNavigate();
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({ identifier: "", code: "", password: "", confirmPassword: "" });
  if (isLoading) return null;
  if (user) return <Navigate to="/" replace />;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (form.password !== form.confirmPassword) { toast.error(t("auth.recoveryMismatch")); return; }
    setPending(true);
    try { await api.recoverPassword(form); toast.success(t("auth.recoverySuccess")); navigate("/login", { replace: true }); }
    catch { toast.error(t("auth.recoveryInvalid")); }
    finally { setPending(false); }
  }
  return <main className="auth-page">
    <section className="auth-aside"><div className="auth-brand"><span className="brand-mark"><IoIosFootball aria-hidden="true" /></span><span>{t("brand.title")}</span></div><div className="auth-story"><p className="eyebrow">{t("auth.privateLeague")}</p><h1>{t("auth.futsal")}<br /><em>{t("auth.your")}</em> {t("auth.team")}</h1><p>{t("auth.description")}</p></div><div className="auth-court" aria-hidden="true"><i /><i /><i /><i /><i /></div></section>
    <section className="auth-form-wrap"><div className="auth-language"><LanguageSwitcher /></div><form className="auth-form" onSubmit={submit}><p className="eyebrow">{t("auth.passwordRecovery")}</p><h2>{t("auth.passwordRecovery")}</h2><p className="muted">{t("auth.recoveryDescription")}</p>
      <div className="recovery-admin-contact"><p>{t("auth.recoveryAdminHelp")}</p><div className="admin-contact-actions recovery-contact-actions"><a className="admin-contact" href="mailto:fantasyfutsalspain@gmail.com" aria-label={t("auth.contactAdminEmail")}><MdAlternateEmail aria-hidden="true" /><span>{t("auth.contactAdminEmail")}</span><small>fantasyfutsalspain@gmail.com</small></a><a className="admin-contact" href="https://www.instagram.com/fantasyfutsal_es/" target="_blank" rel="noreferrer" aria-label={t("auth.contactAdminInstagram")}><FaInstagram aria-hidden="true" /><span>{t("auth.contactAdminInstagram")}</span><small>@fantasyfutsal_es</small></a></div></div>
      <label>{t("auth.identifier")}<input required autoComplete="username" value={form.identifier} onChange={e => setForm({ ...form, identifier: e.target.value })} /></label>
      <label>{t("auth.recoveryCode")}<input required autoComplete="one-time-code" value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase() })} placeholder={t("auth.recoveryCodePlaceholder")} /></label>
      <label>{t("auth.newPassword")}<PasswordInput required minLength={8} autoComplete="new-password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
      <label>{t("auth.confirmNewPassword")}<PasswordInput required minLength={8} autoComplete="new-password" value={form.confirmPassword} onChange={e => setForm({ ...form, confirmPassword: e.target.value })} /></label>
      <button className="button button--wide" disabled={pending}>{pending ? t("auth.wait") : t("auth.recoverPassword")}</button><p className="switch-auth"><Link to="/login">{t("auth.signIn")}</Link></p>
    </form></section>
  </main>;
}
