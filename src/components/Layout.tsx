import { useState, type ReactNode } from 'react';
import { goBack, navigate, routePath, type Route } from '../router.tsx';
import { Icon } from './Icons.tsx';
import Sidebar from './Sidebar.tsx';

interface LayoutProps {
  route: Route;
  folders: string[];
  syncing: boolean;
  collapsed: boolean;
  userEmail: string;
  isAdmin: boolean;
  onSync: () => void;
  onToggleCollapse: () => void;
  children: ReactNode;
}

export default function Layout({
  route,
  folders,
  syncing,
  collapsed,
  userEmail,
  isAdmin,
  onSync,
  onToggleCollapse,
  children,
}: LayoutProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const query = route.name === 'search' ? route.query : '';

  function handleSearchChange(val: string) {
    if (val) {
      navigate(routePath({ name: 'search', query: val }), {
        replace: route.name === 'search',
      });
    } else if (route.name === 'search') {
      goBack('/');
    }
  }

  return (
    <div className="shell">
      <Sidebar
        route={route}
        folders={folders}
        syncing={syncing}
        collapsed={collapsed}
        mobileOpen={mobileNavOpen}
        userEmail={userEmail}
        isAdmin={isAdmin}
        onSync={onSync}
        onToggleCollapse={onToggleCollapse}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="main-col">
        <header className="top-bar">
          <button
            className="ico-btn mob-menu-btn"
            type="button"
            aria-label="Open menu"
            onClick={() => setMobileNavOpen(true)}
          >
            <Icon name="menu" size={18} />
          </button>

          {collapsed && (
            <button
              className="ico-btn expand-sb-btn"
              type="button"
              aria-label="Expand sidebar"
              title="Expand sidebar"
              onClick={onToggleCollapse}
            >
              <Icon name="panelLeft" size={16} />
            </button>
          )}

          <div className={query ? 'search-field has-val' : 'search-field'}>
            <Icon name="search" size={15} className="search-ico" />
            <input
              type="search"
              placeholder="Search…"
              aria-label="Search movies"
              value={query}
              onChange={(e) => handleSearchChange(e.target.value)}
            />
            <button
              className="search-clear"
              type="button"
              aria-label="Clear search"
              onClick={() => goBack('/')}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
        </header>

        <main className="content">{children}</main>
      </div>
    </div>
  );
}
