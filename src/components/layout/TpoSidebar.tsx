import React from 'react';
import { User } from '../../types';
import {
  Archive,
  Award,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  Globe,
  Info,
  LayoutDashboard,
  Lock,
  LogOut,
  Users,
  X,
} from 'lucide-react';
import { PWAInstallButton } from '../common/PWAInstallButton';

interface TpoSidebarProps {
  currentUser: User;
  currentView: string;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onNavigate: (view: string) => void;
  onLogout: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

interface SidebarGroup {
  title: string;
  items: {
    label: string;
    view: string;
    icon: React.ComponentType<{ className?: string }>;
  }[];
}

const TPO_GROUPS: SidebarGroup[] = [
  {
    title: 'Workspace',
    items: [
      { label: 'Overview', view: 'tpo-dashboard', icon: LayoutDashboard },
      { label: 'Manage drives', view: 'tpo-drives', icon: Briefcase },
      { label: 'Global Analytics', view: 'tpo-global-analytics', icon: Globe },
    ],
  },
  {
    title: 'Directory & Records',
    items: [
      { label: 'Student records', view: 'tpo-students', icon: Users },
      { label: 'Placements', view: 'tpo-placements', icon: Award },
    ],
  },
  {
    title: 'System',
    items: [
      { label: 'Data archive', view: 'tpo-expiry', icon: Archive },
      { label: 'Security', view: 'tpo-security', icon: Lock },
    ],
  },
];

export const TpoSidebar: React.FC<TpoSidebarProps> = ({
  currentUser,
  currentView,
  collapsed,
  onToggleCollapse,
  onNavigate,
  onLogout,
  isMobileOpen,
  onCloseMobile,
}) => {
  const handleSelect = (view: string) => {
    onCloseMobile();
    onNavigate(view);
  };

  return (
    <>
      {/* DESKTOP DETACHED LEFT SIDEBAR PANEL */}
      <aside
        aria-label="TPO admin navigation"
        className={`hidden lg:flex shrink-0 flex-col sticky top-[86px] self-start rounded-2xl border border-[var(--color-border)] bg-white shadow-[0_1px_2px_rgba(31,43,36,0.03),0_8px_24px_-16px_rgba(31,43,36,0.12)] transition-[width] duration-200 ${
          collapsed ? 'w-[76px]' : 'w-[244px]'
        }`}
        style={{ maxHeight: 'calc(100vh - 108px)' }}
      >
        {/* Sidebar Header + Collapse Toggle */}
        <div
          className={`flex items-center border-b border-[var(--color-border)] px-3 py-3 ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!collapsed && (
            <div className="min-w-0 pl-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--color-bronze-text)]">
                Navigation
              </p>
              <p className="truncate text-xs text-[var(--color-text-secondary)]">
                {currentUser.username}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--color-border)] bg-[var(--color-page)] text-[var(--color-text-secondary)] transition-colors hover:border-[#C3CEC0] hover:text-[var(--color-forest)]"
          >
            {collapsed ? (
              <ChevronRight className="h-4 w-4" />
            ) : (
              <ChevronLeft className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Grouped Navigation Links */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          {TPO_GROUPS.map((group) => (
            <div key={group.title} className="space-y-1">
              {!collapsed && (
                <p className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6B776D]">
                  {group.title}
                </p>
              )}
              {group.items.map(({ label, view, icon: Icon }) => {
                const isActive =
                  currentView === view ||
                  (view === 'tpo-dashboard' && currentView === 'tpo-home') ||
                  (view === 'tpo-drives' && currentView === 'tpo-analytics');
                return (
                  <button
                    key={view}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    title={collapsed ? label : undefined}
                    onClick={() => handleSelect(view)}
                    className={`flex w-full items-center rounded-xl transition-all ${
                      collapsed
                        ? 'h-11 justify-center px-0'
                        : 'h-10 gap-3 px-3 text-left text-[13px]'
                    } ${
                      isActive
                        ? 'bg-[var(--color-forest)] font-semibold text-white shadow-xs'
                        : 'font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-page)] hover:text-[var(--color-forest)]'
                    }`}
                  >
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 ${
                        isActive ? 'text-[#F0EBCE]' : 'text-[var(--color-moss)]'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{label}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Utility Actions */}
        <div className="border-t border-[var(--color-border)] p-2.5 space-y-1">
          <button
            type="button"
            title={collapsed ? 'About IRON' : undefined}
            aria-current={currentView === 'about' ? 'page' : undefined}
            onClick={() => handleSelect('about')}
            className={`flex w-full items-center rounded-xl transition-colors ${
              collapsed ? 'h-10 justify-center' : 'h-9 gap-3 px-3 text-left text-xs'
            } ${
              currentView === 'about'
                ? 'bg-[var(--color-ivory)] font-semibold text-[var(--color-forest)]'
                : 'font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-page)] hover:text-[var(--color-forest)]'
            }`}
          >
            <Info className="h-4 w-4 shrink-0" />
            {!collapsed && <span>About IRON</span>}
          </button>

          <button
            type="button"
            title={collapsed ? 'Sign out' : undefined}
            onClick={onLogout}
            className={`flex w-full items-center rounded-xl font-medium text-[var(--color-text-secondary)] transition-colors hover:bg-rose-50 hover:text-rose-700 ${
              collapsed ? 'h-10 justify-center' : 'h-9 gap-3 px-3 text-left text-xs'
            }`}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      {/* MOBILE / TABLET SLIDE-UP SHEET DRAWER FOR TPO */}
      {isMobileOpen && (
        <div className="fixed inset-0 z-50 flex items-end bg-[#1F2B24]/50 backdrop-blur-xs lg:hidden">
          <div className="fixed inset-0" onClick={onCloseMobile} aria-hidden="true" />
          <div className="relative z-10 w-full max-h-[85vh] overflow-y-auto rounded-t-3xl border border-[var(--color-border)] bg-white p-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#CBD4C7]" aria-hidden="true" />

            <div className="mb-3 flex items-center justify-between border-b border-[var(--color-border)] px-1 pb-3">
              <div>
                <p className="text-sm font-bold text-[var(--color-forest)]">TPO Admin Menu</p>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Signed in as {currentUser.username}
                </p>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className="flex h-10 w-10 items-center justify-center rounded-xl text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              {TPO_GROUPS.map((group) => (
                <div key={group.title} className="space-y-1">
                  <p className="px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6B776D]">
                    {group.title}
                  </p>
                  <div className="grid gap-1 sm:grid-cols-2">
                    {group.items.map(({ label, view, icon: Icon }) => {
                      const isActive =
                        currentView === view ||
                        (view === 'tpo-dashboard' && currentView === 'tpo-home') ||
                        (view === 'tpo-drives' && currentView === 'tpo-analytics');
                      return (
                        <button
                          key={view}
                          type="button"
                          onClick={() => handleSelect(view)}
                          className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                            isActive
                              ? 'bg-[var(--color-forest)] text-white'
                              : 'bg-[var(--color-page)] text-[var(--color-text-primary)] hover:bg-[#EEF1EC]'
                          }`}
                        >
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive ? 'text-[#F0EBCE]' : 'text-[var(--color-moss)]'
                            }`}
                          />
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <PWAInstallButton className="w-full" />

              <div className="grid gap-1.5 border-t border-[var(--color-border)] pt-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => handleSelect('about')}
                  className={`flex min-h-11 items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                    currentView === 'about'
                      ? 'bg-[var(--color-ivory)] text-[var(--color-forest)]'
                      : 'border border-[var(--color-border)] text-[var(--color-text-primary)]'
                  }`}
                >
                  <Info className="h-4 w-4 shrink-0" />
                  <span>About IRON</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseMobile();
                    onLogout();
                  }}
                  className="flex min-h-11 items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-sm font-semibold text-rose-700"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
