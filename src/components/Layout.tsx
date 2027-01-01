import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { navigate, routePath, type Route } from '../router.tsx';
import { Icon } from './Icons.tsx';
import Sidebar from './Sidebar.tsx';

interface LayoutProps {
  route: Route;
  folders: string[];
  activeFolder: string | null;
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
  activeFolder,
  syncing,
  collapsed,
  userEmail,
  isAdmin,
  onSync,
  onToggleCollapse,
  children,
}: LayoutProps) {
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const query = route.name === 'search' ? route.query : '';

  const closeMobile = useCallback((restoreFocus = false) => {
    setMobileNavOpen((wasOpen) => {
      if (wasOpen && restoreFocus) {
        requestAnimationFrame(() => menuBtnRef.current?.focus());
      }
      return false;
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.matches('input, textarea, select') || target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  function handleSearchChange(val: string) {
    if (val) {
      navigate(routePath({ name: 'search', query: val }), {
        replace: route.name === 'search',
      });
    } else if (route.name === 'search') {
      navigate('/search', { replace: true });
    }
  }

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Sidebar
        route={route}
        folders={folders}
        activeFolder={activeFolder}
        syncing={syncing}
        collapsed={collapsed}
        mobileOpen={mobileNavOpen}
        userEmail={userEmail}
        isAdmin={isAdmin}
        onSync={onSync}
        onToggleCollapse={onToggleCollapse}
        onCloseMobile={closeMobile}
      />

      <div className="main-col">
        <header className="top-bar">
          <button
            ref={menuBtnRef}
            className="ico-btn mob-menu-btn"
            type="button"
            aria-label="Open menu"
            aria-expanded={mobileNavOpen}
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
              ref={searchInputRef}
              type="search"
              placeholder="Search…"
              aria-label="Search movies"
              value={query}
              onChange={(e) => handleSearchChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  if (query) handleSearchChange('');
                  else e.currentTarget.blur();
                }
              }}
            />
            <kbd className="search-kbd" aria-hidden="true">/</kbd>
            <button
              className="search-clear"
              type="button"
              aria-label="Clear search"
              onClick={() => {
                handleSearchChange('');
                searchInputRef.current?.focus();
              }}
            >
              <Icon name="x" size={14} />
            </button>
          </div>
          {syncing && <div className="sync-bar" role="status" aria-label="Syncing library" />}
        </header>

        <main id="main-content" className="content" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}
