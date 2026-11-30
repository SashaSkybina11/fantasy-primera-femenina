import { Loader } from "../components/Loader";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Avatar } from "../components/Avatar";
import { useAuth } from "../contexts/AuthContext";
import { api } from "../services/api";
import { useLocale } from "../contexts/LocaleContext";
import { optimizeAvatar } from "../utils/avatar";
import { PasswordInput } from "../components/PasswordInput";
import { Modal } from "../components/Modal";
import { useNavigate } from "react-router-dom";

export function ProfilePage() {
  const profile = useQuery({ queryKey: ["profile"], queryFn: api.profile });
  const recoveryCode = useQuery({ queryKey: ["my-recovery-code"], queryFn: api.myRecoveryCode, enabled: profile.data?.role === "USER" });
  const queryClient = useQueryClient();
  const { setUser, logout } = useAuth();
  const navigate = useNavigate();
  const { t } = useLocale();
  const input = useRef<HTMLInputElement>(null);
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [instagram, setInstagram] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [contactConsent, setContactConsent] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);
  useEffect(() => {
    if (profile.data && !edit) {
      setName(profile.data.name);
      setTeamName(profile.data.fantasyTeam.name);
      setInstagram(profile.data.instagram ?? "");
      setWhatsapp(profile.data.whatsapp ?? "");
      setContactConsent(profile.data.contactConsent);
    }
  }, [profile.data, edit]);
  const save = useMutation({
    mutationFn: async () => {
      const form = new FormData();
      form.set("name", name);
      form.set("teamName", teamName);
      form.set("instagram", instagram);
      form.set("whatsapp", whatsapp);
      form.set("contactConsent", String(contactConsent));
      if (avatar) form.set("avatar", await optimizeAvatar(avatar));
      return api.updateProfile(form);
    },
    onSuccess: (result) => {
      setUser(result);
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      void queryClient.invalidateQueries({ queryKey: ["team"] });
      setEdit(false);
      setAvatar(null);
      toast.success(t("profile.saved"));
    },
    onError: (error) => toast.error(error.message),
  });
  const removeAvatar = useMutation({
    mutationFn: () => {
      const form = new FormData();
      form.set("removeAvatar", "true");
      return api.updateProfile(form);
    },
    onSuccess: (result) => {
      setUser(result);
      void queryClient.invalidateQueries({ queryKey: ["profile"] });
      toast.success(t("profile.avatarRemoved"));
    },
    onError: (error) => toast.error(error.message),
  });
  const changePassword = useMutation({
    mutationFn: () => api.updatePassword({ currentPassword, newPassword }),
    onSuccess: async () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      await logout().catch(() => {});
      toast.success(t("profile.passwordSaved"));
    },
    onError: (error) => toast.error(error.message),
  });
  const deleteAccount = useMutation({
    mutationFn: api.deleteAccount,
    onSuccess: async () => {
      setDeleteDialogOpen(false);
      await logout().catch(() => {});
      navigate("/login", { replace: true });
    },
  });
  const copyRecoveryCode = async () => {
    if (!recoveryCode.data?.code) return;
    try {
      await navigator.clipboard.writeText(recoveryCode.data.code);
      toast.success(t("profile.recoveryCodeCopied"));
    } catch {
      toast.error(t("error.generic"));
    }
  };
  if (profile.isLoading)
    return <div className="state-card"><Loader label={t("loading.profile")} /></div>;
  if (profile.isError || !profile.data)
    return (
      <div className="state-card state-card--error">{t("error.generic")}</div>
    );
  const data = profile.data;
  return (
    <div className="page page--narrow profile-page">
      <header className="page-heading">
        <p className="eyebrow">{t("profile.space")}</p>
        <h1>{t("profile.title")}</h1>
      </header>
      <section className="profile-card">
        <div className="profile-card__identity">
          <Avatar name={data.name} src={data.avatarUrl} size="lg" />
          <div>
            <h2>{data.name}</h2>
            <p>{data.email}</p>
          </div>
        </div>
        {!edit ? (
          <>
            <div className="profile-stat">
              <span>{t("profile.teamName")}</span>
              <strong>{data.fantasyTeam.name}</strong>
            </div>
            <div className="contact-links">
              {data.instagramUrl && (
                <a href={data.instagramUrl} target="_blank" rel="noreferrer">
                  Instagram @{data.instagram}
                </a>
              )}
              {data.whatsappUrl && (
                <a href={data.whatsappUrl} target="_blank" rel="noreferrer">
                  WhatsApp {data.whatsapp}
                </a>
              )}
            </div>
            <small className="muted">
              {t("profile.registeredAt")}: {new Date(data.createdAt).toLocaleDateString()}
            </small>
            <button className="button" onClick={() => setEdit(true)}>
              {t("profile.edit")}
            </button>
          </>
        ) : (
          <form
            className="profile-form"
            onSubmit={(event) => {
              event.preventDefault();
              save.mutate();
            }}
          >
            <label>
              {t("auth.name")}
              <input
                required
                minLength={2}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label>
              {t("profile.teamName")}
              <input
                required
                minLength={2}
                value={teamName}
                onChange={(event) => setTeamName(event.target.value)}
              />
            </label>
            <label>
              Instagram
              <input
                value={instagram}
                onChange={(event) => setInstagram(event.target.value)}
                placeholder={t("profile.instagramPlaceholder")}
              />
            </label>
            <label>
              WhatsApp
              <input
                value={whatsapp}
                onChange={(event) => setWhatsapp(event.target.value)}
                placeholder="+346XXXXXXXX"
              />
            </label>
            <label className="consent-check">
              <input
                type="checkbox"
                checked={contactConsent}
                onChange={(event) => setContactConsent(event.target.checked)}
              />
              {t("profile.contactConsent")}
            </label>
            <div className="avatar-edit">
              <input
                ref={input}
                className="visually-hidden"
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/heic,image/heif"
                onChange={(event) => setAvatar(event.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                className="button button--secondary"
                onClick={() => input.current?.click()}
              >
                {avatar ? avatar.name : t("profile.upload")}
              </button>
              {data.avatarUrl && (
                <button
                  type="button"
                  className="text-button text-button--danger"
                  onClick={() => removeAvatar.mutate()}
                  disabled={removeAvatar.isPending}
                >
                  {t("profile.removeAvatar")}
                </button>
              )}
            </div>
            <div className="form-actions profile-edit-actions">
              <button className="button" disabled={save.isPending}>
                {save.isPending
                  ? t("profile.saving")
                  : t("profile.saveChanges")}
              </button>
              <button
                type="button"
                className="button button--ghost"
                onClick={() => setEdit(false)}
              >
                {t("profile.cancel")}
              </button>
            </div>
          </form>
        )}
      </section>
      {data.role === "USER" && <section className="profile-card profile-recovery-code">
        <div>
          <p className="eyebrow">{t("profile.security")}</p>
          <h2>{t("profile.recoveryCodeTitle")}</h2>
          <p className="muted">{t("profile.recoveryCodeHelp")}</p>
        </div>
        {recoveryCode.isPending ? <Loader label={t("loading.app")} /> : recoveryCode.isError ? <p className="state-card state-card--error" role="alert">{t("error.generic")} <button type="button" className="button button--secondary" onClick={() => void recoveryCode.refetch()}>{t("matches.retry")}</button></p> : <div className="profile-recovery-code__value"><code>{recoveryCode.data.code}</code><button type="button" className="button button--secondary" onClick={() => void copyRecoveryCode()}>{t("profile.recoveryCodeCopy")}</button></div>}
      </section>}
    <section className="profile-card profile-card--password">
        <div>
          <p className="eyebrow">{t("profile.security")}</p>
          <h2>{t("profile.passwordTitle")}</h2>
          <p className="muted">{t("profile.passwordDescription")}</p>
        </div>
        <form
          className="profile-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (newPassword !== confirmPassword) {
              toast.error(t("profile.passwordMismatch"));
              return;
            }
            changePassword.mutate();
          }}
        >
          <label>
            {t("profile.currentPassword")}
            <PasswordInput
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label>
            {t("profile.newPassword")}
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </label>
          <label>
            {t("profile.confirmPassword")}
            <PasswordInput
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </label>
          <div className="form-actions">
            <button className="button" disabled={changePassword.isPending}>
              {changePassword.isPending
                ? t("profile.saving")
                : t("profile.changePassword")}
            </button>
          </div>
        </form>
      </section>
      {data.role === "USER" && <section className="profile-card account-delete-card">
        <div>
          <p className="eyebrow">{t("profile.security")}</p>
          <h2>{t("profile.deleteAccountTitle")}</h2>
          <p className="muted">{t("profile.deleteAccountDescription")}</p>
        </div>
        <button type="button" className="button button--danger account-delete-trigger" onClick={() => { deleteAccount.reset(); setDeleteConfirmed(false); setDeleteDialogOpen(true); }}>
          {t("profile.deleteAccount")}
        </button>
      </section>}
      {deleteDialogOpen && <Modal title={t("profile.deleteAccountTitle")} onClose={() => { if (!deleteAccount.isPending) setDeleteDialogOpen(false); }} className="account-delete-modal">
        <p className="account-delete-warning">{t("profile.deleteAccountWarning")}</p>
        <label className="consent-check account-delete-consent">
          <input type="checkbox" checked={deleteConfirmed} disabled={deleteAccount.isPending} onChange={(event) => setDeleteConfirmed(event.target.checked)} />
          <span>{t("profile.deleteAccountConfirm")}</span>
        </label>
        {deleteAccount.isError && <p className="state-card state-card--error" role="alert">{t("error.generic")}</p>}
        <div className="modal-actions account-delete-actions">
          <button type="button" className="button button--secondary" disabled={deleteAccount.isPending} onClick={() => setDeleteDialogOpen(false)}>{t("profile.cancel")}</button>
          <button type="button" className="button button--danger" disabled={!deleteConfirmed || deleteAccount.isPending} onClick={() => deleteAccount.mutate()}>{deleteAccount.isPending ? t("profile.deletingAccount") : t("profile.deleteAccount")}</button>
        </div>
      </Modal>}
    </div>
  );
}
