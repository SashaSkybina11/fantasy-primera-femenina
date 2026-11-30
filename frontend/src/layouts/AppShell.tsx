import { RxCross1 } from "react-icons/rx";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { IoSunnyOutline, IoMoonOutline, IoMenuOutline, IoHomeOutline, IoFootballOutline, IoTrophyOutline, IoCalendarOutline, IoShieldOutline, IoPersonOutline, IoPeopleCircleOutline, IoPodiumOutline } from "react-icons/io5";
import { LuBookOpenText } from "react-icons/lu";
import { FaRankingStar } from "react-icons/fa6";
import { FaInstagram, FaRegStar, FaShoppingCart, FaUsers } from "react-icons/fa";
import { RiTargetFill } from "react-icons/ri";
import { MdOutlineEuroSymbol, MdAdminPanelSettings, MdAlternateEmail, MdSupportAgent } from "react-icons/md";
import { IoMdNotificationsOutline } from "react-icons/io";
import { MdOutlineNotificationsActive } from "react-icons/md";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { Avatar } from "../components/Avatar";
import { LanguageSwitcher } from "../components/LanguageSwitcher";
import { useLocale } from "../contexts/LocaleContext";
import { api } from "../services/api";

type IconName =
  | "participants"
  | "friends"
  | "trophy"
  | "ranking"
  | "rules"
  | "home"
  | "my-team"
  | "purchase"
  | "prices"
  | "scorers"
  | "calendar"
  | "teams"
  | "profile"
  | "admin"
  | "standings"
  | "ideal-five";

function FootballIcon({ name }: { name: IconName }) {
  const icons = { home: IoHomeOutline, "my-team": IoFootballOutline, purchase: FaShoppingCart, trophy: IoTrophyOutline, calendar: IoCalendarOutline, teams: IoShieldOutline, participants: FaUsers, friends: IoPeopleCircleOutline, ranking: IoPodiumOutline, rules: LuBookOpenText, profile: IoPersonOutline, prices: MdOutlineEuroSymbol, scorers: RiTargetFill, admin: MdAdminPanelSettings, standings: FaRankingStar, "ideal-five": FaRegStar };
  const Icon = icons[name];
  return <Icon aria-hidden="true" />;
}

function NavLinks({
  mobile = false,
  isAdmin = false,
  onNavigate,
}: {
  mobile?: boolean;
  isAdmin?: boolean;
  onNavigate?: () => void;
}) {
  const { t } = useLocale();
  const notifications = useQuery({ queryKey: ["notification-unread-count"], queryFn: api.unreadNotificationCount, refetchInterval: 30000 });
  const navigation = [
    {
      to: "/rules",
      label: t("nav.rules"),
      icon: "rules" as const,
      special: true,
    },
    { to: "/notifications", label: t("notifications.title"), icon: "notifications" as const },
    { to: "/", label: t("nav.home"), icon: "home" as const, end: true },
    {
      to: "/my-team",
      label: t("nav.myTeam"),
      mobile: t("nav.team"),
      icon: "my-team" as const,
    },
    { to: "/purchase-players", label: t("nav.purchase"), icon: "purchase" as const },
    { to: "/ideal-five", label: t("nav.idealFive"), icon: "ideal-five" as const },
    { to: "/leaderboard", label: t("nav.leaderboard"), icon: "ranking" as const },
    { to: "/friend-leagues", label: t("nav.friends"), icon: "friends" as const },
    { to: "/results", label: t("matches.title"), icon: "trophy" as const },
    { to: "/player-prices", label: t("prices.title"), icon: "prices" as const },
    { to: "/standings", label: t("calendar.standingsTitle"), icon: "standings" as const },
    { to: "/scorers", label: t("scorers.title"), icon: "scorers" as const },
    { to: "/league", label: t("nav.league"), icon: "participants" as const },
    { to: "/teams", label: t("nav.teams"), icon: "teams" as const },
    { to: "/profile", label: t("nav.profile"), icon: "profile" as const },
    ...(isAdmin ? [{ to: "/admin/notifications", label: t("notifications.adminTitle"), icon: "admin" as const }] : []),
    ...(isAdmin ? [{ to: "/admin/support", label: t("support.adminInbox"), icon: "support" as const }] : []),
    ...(isAdmin
      ? [
          {
            to: "/admin",
            label: t("nav.admin"),
            icon: "admin" as const,
            end: true,
          },
          {
            to: "/admin/recovery-codes",
            label: t("admin.recoveryCodes"),
            icon: "admin" as const,
          },
          {
            to: "/admin/matches",
            label: t("matches.admin"),
            icon: "admin" as const,
          },
          {
            to: "/admin/postponed-matches",
            label: t("matches.postponedAdmin"),
            icon: "admin" as const,
          },
          {
            to: "/admin/player-prices",
            label: t("prices.title"),
            icon: "admin" as const,
          },
          {
            to: "/admin/players",
            label: t("adminPlayers.title"),
            icon: "admin" as const,
          },
        ]
      : []),
  ];
  return (
    <>
      {navigation.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `nav-link ${"special" in item && item.special ? "nav-link--rules" : ""} ${isActive ? "nav-link--active" : ""}`
          }
        >
          <i>
            {item.icon === "support" ? <MdSupportAgent aria-hidden="true" /> : item.icon === "notifications" ? notifications.data?.unreadCount ? <MdOutlineNotificationsActive className="notifications-bell notifications-bell--unread" aria-label={t("notifications.unread")} /> : <IoMdNotificationsOutline className="notifications-bell" aria-hidden="true" /> : <FootballIcon name={item.icon} />}
          </i>
          <span>{mobile ? (item.mobile ?? item.label) : item.label}</span>
          {item.icon === "notifications" && Boolean(notifications.data?.unreadCount) && <b className="notification-count">{notifications.data?.unreadCount}</b>}
        </NavLink>
      ))}
    </>
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { t } = useLocale();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const logoutCloseButton = useRef<HTMLButtonElement>(null);
  const logoutTrigger = useRef<HTMLElement | null>(null);
  const requestSignOut = (event: React.MouseEvent<HTMLButtonElement>) => {
    logoutTrigger.current = event.currentTarget;
    setMenuOpen(false);
    setLogoutDialogOpen(true);
  };
  const signOut = async () => {
    await logout();
    setLogoutDialogOpen(false);
    navigate("/login");
  };
  const closeMenu = () => setMenuOpen(false);

  useEffect(() => {
    if (!logoutDialogOpen) {
      logoutTrigger.current?.focus();
      return;
    }
    logoutCloseButton.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLogoutDialogOpen(false);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [logoutDialogOpen]);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink to="/" end className="brand">
          <span className="brand-mark">
            <IoFootballOutline aria-hidden="true" />
          </span>
          <span>{t("brand.title")}</span>
        </NavLink>
        <nav className="sidebar__nav" aria-label={t("nav.primary")}>
          <NavLinks isAdmin={user?.role === "ADMIN"} />
        </nav>
        <div className="sidebar__bottom">
          <LanguageSwitcher />
          <button className="theme-toggle" onClick={toggleTheme}>
            {theme === "light" ? <IoSunnyOutline aria-hidden="true" /> : <IoMoonOutline aria-hidden="true" />}
            {theme === "light" ? t("theme.light") : t("theme.dark")}
          </button>
          {user && (
            <div className="user-mini">
              <Avatar name={user.name} src={user.avatarUrl} size="sm" />
              <span>{user.name}</span>
            </div>
          )}
          <button className="logout-button" onClick={requestSignOut}>
            {t("nav.logout")}
          </button>
        </div>
      </aside>
      <header className="mobile-header">
        <NavLink to="/" end className="mobile-brand">
          <span className="brand-mark">
            <IoFootballOutline aria-hidden="true" />
          </span>
          <span>{t("brand.title")}</span>
        </NavLink>
        <div className="mobile-controls">
          <button
            className="mobile-theme-toggle"
            onClick={toggleTheme}
            aria-label={t("theme.switch")}
          >
            {theme === "light" ? <IoMoonOutline aria-hidden="true" /> : <IoSunnyOutline aria-hidden="true" />}
          </button>
          <button
            className="menu-toggle"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={t("nav.openMenu")}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
          >
            <IoMenuOutline aria-hidden="true" />
          </button>
        </div>
      </header>
      <>
          <button
            className={`mobile-menu-backdrop${menuOpen ? " mobile-menu-backdrop--open" : ""}`}
            tabIndex={-1}
            aria-hidden={!menuOpen}
            onClick={closeMenu}
            aria-label={t("nav.closeMenu")}
          />
          <aside
            id="mobile-menu"
            className={`mobile-menu${menuOpen ? " mobile-menu--open" : ""}`}
            aria-label={t("nav.primary")}
            aria-hidden={!menuOpen}
            ref={(element) => { if (element) element.inert = !menuOpen; }}
          >
            <div className="mobile-menu__head">
              <span>{t("nav.menu")}</span>
              <button
                className="icon-button"
                onClick={closeMenu}
                aria-label={t("nav.closeMenu")}
              >
                <RxCross1 className="ui-cross" aria-hidden="true" />
              </button>
            </div>
            <nav>
              <NavLinks
                mobile
                isAdmin={user?.role === "ADMIN"}
                onNavigate={closeMenu}
              />
            </nav>
            <div className="mobile-menu__bottom">
              <LanguageSwitcher />
              <button className="theme-toggle" onClick={toggleTheme}>
                {theme === "light" ? <IoSunnyOutline aria-hidden="true" /> : <IoMoonOutline aria-hidden="true" />}
                {theme === "light" ? t("theme.light") : t("theme.dark")}
              </button>
              {user && (
                <div className="user-mini">
                  <Avatar name={user.name} src={user.avatarUrl} size="sm" />
                  <span>{user.name}</span>
                </div>
              )}
              <button className="logout-button" onClick={requestSignOut}>
                {t("nav.logout")}
              </button>
            </div>
          </aside>
      </>
      {logoutDialogOpen && (
        <div
          className="logout-modal-backdrop"
          onClick={() => setLogoutDialogOpen(false)}
        >
          <section
            className="logout-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-modal-title"
            aria-describedby="logout-modal-description"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              ref={logoutCloseButton}
              className="logout-modal__close"
              onClick={() => setLogoutDialogOpen(false)}
              aria-label={t("logout.close")}
            >
              <RxCross1 className="ui-cross" aria-hidden="true" />
            </button>
            <p className="eyebrow">{t("logout.eyebrow")}</p>
            <h2 id="logout-modal-title">{t("logout.title")}</h2>
            <p id="logout-modal-description">{t("logout.description")}</p>
            <div className="logout-modal__actions">
              <button className="logout-modal__confirm" onClick={signOut}>
                {t("logout.confirm")}
              </button>
              <button
                className="logout-modal__cancel"
                onClick={() => setLogoutDialogOpen(false)}
              >
                {t("logout.cancel")}
              </button>
            </div>
          </section>
        </div>
      )}
      <main className="page-content">
        <Outlet />
        <footer className="site-footer">
          <div className="admin-contact-actions">
            <a className="admin-contact" href="mailto:fantasyfutsalspain@gmail.com" aria-label={t("footer.email")} title={t("footer.email")}><MdAlternateEmail aria-hidden="true" /></a>
            <button className="admin-contact" type="button" aria-label={user?.role === "ADMIN" ? t("support.adminInbox") : t("support.openChat")} title={user?.role === "ADMIN" ? t("support.adminInbox") : t("support.openChat")} onClick={() => navigate(user?.role === "ADMIN" ? "/admin/support" : "/support")}><MdSupportAgent aria-hidden="true" /></button>
            <a className="admin-contact" href="https://www.instagram.com/fantasyfutsal_es/" target="_blank" rel="noreferrer" aria-label="Instagram Fantasy Futsal" title="Instagram"><FaInstagram aria-hidden="true" /></a>
          </div>
        </footer>
      </main>
    </div>
  );
}
