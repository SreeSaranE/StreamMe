import { resolveFolderIcon } from '../../shared/folder-icons.ts';
import { Link, routePath, type Route } from '../router.tsx';
import { Icon } from './Icons.tsx';

interface SidebarProps {
  route: Route;
  folders: string[];
  syncing: boolean;
  collapsed: boolean;
  mobileOpen: boolean;
  userEmail: string;
  isAdmin: boolean;
  onSync: () => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
}

export default function Sidebar({
  route,
  folders,
  syncing,
  collapsed,
  mobileOpen,
  userEmail,
  isAdmin,
  onSync,
  onToggleCollapse,
  onCloseMobile,
}: SidebarProps) {
  const initial = (userEmail || 'U').trim().charAt(0).toUpperCase();

  return (
    <>
      <div
        className={mobileOpen ? 'sb-backdrop open' : 'sb-backdrop'}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        className={mobileOpen ? 'sidebar mobile-open' : 'sidebar'}
        aria-label="Primary navigation"
      >
        <div className="sb-head">
          <Link className="brand" to="/" title="StreamMe" onClick={onCloseMobile}>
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
            className="sb-close-btn"
            type="button"
            onClick={onCloseMobile}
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
              onClick={onCloseMobile}
            >
              <Icon name="home" size={17} />
              <span className="nav-label">Home</span>
            </Link>
            <Link
              className={route.name === 'mylist' ? 'nav-item active' : 'nav-item'}
              to="/mylist"
              title="My List"
              onClick={onCloseMobile}
            >
              <Icon name="heart" size={17} />
              <span className="nav-label">My List</span>
            </Link>
            <Link
              className={route.name === 'history' ? 'nav-item active' : 'nav-item'}
              to="/history"
              title="History"
              onClick={onCloseMobile}
            >
              <Icon name="clock" size={17} />
              <span className="nav-label">History</span>
            </Link>
          </div>

          {folders.length > 0 && (
            <div className="sb-group">
              <div className="sb-label">Folders</div>
              {folders.map((name) => {
                const isActive = route.name === 'folder' && route.folder === name;
                return (
                  <Link
                    key={name}
                    className={isActive ? 'nav-item active' : 'nav-item'}
                    to={routePath({ name: 'folder', folder: name })}
                    title={name}
                    onClick={onCloseMobile}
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
              onClick={onCloseMobile}
            >
              <Icon name="shield" size={17} />
              <span className="nav-label">Administration</span>
            </Link>
          )}
          <Link
            className={route.name === 'settings' ? 'acct-btn active' : 'acct-btn'}
            to="/settings"
            title="Settings"
            aria-label="Open Settings"
            onClick={onCloseMobile}
          >
            <span className="avatar">{initial}</span>
            <span className="acct-email">{userEmail}</span>
          </Link>
        </div>
      </aside>
    </>
  );
}
