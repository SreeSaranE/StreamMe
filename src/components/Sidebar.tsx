import { useEffect, useRef } from 'react';
import { resolveFolderIcon } from '../../shared/folder-icons.ts';
import { Link, routePath, type Route } from '../router.tsx';
import { Icon } from './Icons.tsx';

interface SidebarProps {
  route: Route;
  folders: string[];
  activeFolder: string | null;
  syncing: boolean;
  collapsed: boolean;
  mobileOpen: boolean;
  userEmail: string;
  isAdmin: boolean;
  onSync: () => void;
  onToggleCollapse: () => void;
  onCloseMobile: (restoreFocus?: boolean) => void;
}

export default function Sidebar({
  route,
  folders,
  activeFolder,
  syncing,
  collapsed,
  mobileOpen,
  userEmail,
  isAdmin,
  onSync,
  onToggleCollapse,
  onCloseMobile,
}: SidebarProps) {
  const trimmedEmail = (userEmail || '').trim();
  const atIndex = trimmedEmail.indexOf('@');
  const displayName = atIndex > 0 ? trimmedEmail.slice(0, atIndex) : trimmedEmail;
  const initial = (displayName || 'U').charAt(0).toUpperCase();
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const raf = requestAnimationFrame(() => closeBtnRef.current?.focus());
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseMobile(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen, onCloseMobile]);

  return (
    <>
      <div
        className={mobileOpen ? 'sb-backdrop open' : 'sb-backdrop'}
        onClick={() => onCloseMobile(false)}
        aria-hidden="true"
      />
      <aside
        className={mobileOpen ? 'sidebar mobile-open' : 'sidebar'}
        aria-label="Primary navigation"
      >
        <div className="sb-head">
          <Link className="brand" to="/" title="StreamMe" onClick={() => onCloseMobile(false)}>
            <span className="brand-full">StreamMe</span>
            <span className="brand-short">S</span>
          </Link>
          <button
            className="sb-collapse-btn"
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon name="panelLeft" size={16} />
          </button>
          <button
            ref={closeBtnRef}
            className="sb-close-btn"
            type="button"
            onClick={() => onCloseMobile(true)}
            title="Close menu"
            aria-label="Close menu"
          >
            <Icon name="x" size={17} />
          </button>
        </div>

        <nav className="sb-nav">
          <div className="sb-group">
            <Link
              className={route.name === 'home' ? 'nav-item active' : 'nav-item'}
              to="/"
              title="Home"
              onClick={() => onCloseMobile(false)}
            >
              <Icon name="home" size={17} />
              <span className="nav-label">Home</span>
            </Link>
            <Link
              className={route.name === 'mylist' ? 'nav-item active' : 'nav-item'}
              to="/mylist"
              title="My List"
              onClick={() => onCloseMobile(false)}
            >
              <Icon name="heart" size={17} />
              <span className="nav-label">My List</span>
            </Link>
            <Link
              className={
                route.name === 'history' || route.name === 'history-series'
                  ? 'nav-item active'
                  : 'nav-item'
              }
              to="/history"
              title="History"
              onClick={() => onCloseMobile(false)}
            >
              <Icon name="clock" size={17} />
              <span className="nav-label">History</span>
            </Link>
          </div>

          {folders.length > 0 && (
            <div className="sb-group">
              <div className="sb-label">Folders</div>
              {folders.map((name) => {
                const isActive =
                  (route.name === 'folder' && route.folder === name) || activeFolder === name;
                return (
                  <Link
                    key={name}
                    className={isActive ? 'nav-item active' : 'nav-item'}
                    to={routePath({ name: 'folder', folder: name })}
                    title={name}
                    onClick={() => onCloseMobile(false)}
                  >
                    <Icon name={resolveFolderIcon(name)} size={17} />
                    <span className="nav-label">{name}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </nav>

        <div className="sb-foot">
          <button
            className="nav-item"
            type="button"
            onClick={onSync}
            disabled={syncing}
            title="Refresh"
          >
            <Icon name="refresh" size={17} className={syncing ? 'spin' : ''} />
            <span className="nav-label">{syncing ? 'Syncing…' : 'Refresh'}</span>
          </button>
          {isAdmin && (
            <Link
              className={route.name === 'admin' ? 'nav-item active' : 'nav-item'}
              to="/admin"
              title="Administration"
              onClick={() => onCloseMobile(false)}
            >
              <Icon name="shield" size={17} />
              <span className="nav-label">Administration</span>
            </Link>
          )}
          <Link
            className={route.name === 'settings' ? 'acct-btn active' : 'acct-btn'}
            to="/settings"
            title={userEmail ? `Settings — ${userEmail}` : 'Settings'}
            aria-label="Open Settings"
            onClick={() => onCloseMobile(false)}
          >
            <span className="avatar">{initial}</span>
            <span className="acct-meta">
              <span className="acct-email">{displayName}</span>
              <span className="acct-sub">Settings</span>
            </span>
            <Icon name="settings" size={14} className="acct-gear" />
          </Link>
        </div>
      </aside>
    </>
  );
}
