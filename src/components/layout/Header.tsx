import React from 'react';
import { User } from '../../types';
import {
  ArrowRight,
  Award,
  Briefcase,
  ClipboardCheck,
  Compass,
  Info,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  MoreHorizontal,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import iconSrc from '../../icon.svg';
import { PWAInstallButton } from '../common/PWAInstallButton';

interface HeaderProps {
  currentUser: User | null;
  currentView: string;
  onNavigate: (view: string) => void;
  onOpenLogin: () => void;
  onLogout: () => void;
  onOpenTpoDrawer?: () => void;
}

const PUBLIC_NAV = [
  { label: 'Recruitment drives', shortLabel: 'Drives', view: 'public-drives', icon: Compass },
  { label: 'About IRON', shortLabel: 'About', view: 'about', icon: Info },
];

const COORDINATOR_NAV = [
  { label: 'Assigned drive', shortLabel: 'Drive', view: 'coordinator-dashboard', icon: UserCheck },
  { label: 'Batch management', shortLabel: 'Batches', view: 'coordinator-batches', icon: Layers },
];

const TPO_MOBILE_TABS = [
  { shortLabel: 'Overview', view: 'tpo-dashboard', icon: LayoutDashboard },
  { shortLabel: 'Drives', view: 'tpo-drives', icon: Briefcase },
  { shortLabel: 'Students', view: 'tpo-students', icon: Users },
  { shortLabel: 'Placements', view: 'tpo-placements', icon: Award },
];

export const Header: React.FC<HeaderProps> = ({
  currentUser,
  currentView,
  onNavigate,
  onOpenLogin,
  onLogout,
  onOpenTpoDrawer,
}) => {
  const isPublic = !currentUser;
  const isTpo = currentUser?.role === 'TPO';
  const isCoordinator = currentUser?.role === 'COORDINATOR';
  const isHr = currentUser?.role === 'HR';

  const homeView = isTpo
    ? 'tpo-dashboard'
    : isCoordinator
    ? 'coordinator-dashboard'
    : isHr
    ? 'hr-dashboard'
    : 'public-drives';

  const roleMeta = isTpo
    ? { label: 'TPO Admin', icon: ShieldCheck }
    : isCoordinator
    ? { label: 'Coordinator', icon: UserCheck }
    : isHr
    ? { label: 'Company HR', icon: Briefcase }
    : null;

  const RoleIcon = roleMeta?.icon;

  return (
    <>
      {/* SINGLE CLEAN FLOATING TOP BAR — Detached from content & TPO sidebar */}
      <div className="sticky top-0 z-30 w-full px-3 pt-[max(0.625rem,env(safe-area-inset-top))] sm:px-6 sm:pt-3.5 lg:px-8">
        <header className="mx-auto flex h-[56px] max-w-[1440px] items-center justify-between gap-3 rounded-2xl border border-[var(--color-border)] bg-white/95 px-3.5 shadow-[0_1px_2px_rgba(31,43,36,0.04),0_8px_24px_-16px_rgba(31,43,36,0.16)] backdrop-blur-md sm:h-[62px] sm:px-5">
          {/* Left: Brand Lockup + Optional TPO Mobile Menu */}
          <div className="flex items-center gap-2.5 min-w-0 shrink-0">
            {isTpo && onOpenTpoDrawer && (
              <button
                type="button"
                onClick={onOpenTpoDrawer}
                aria-label="Open admin navigation"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] text-[var(--color-forest)] transition-colors hover:border-[#C3CEC0] hover:bg-[#EEF1EC] lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => onNavigate(homeView)}
              className="flex items-center gap-2.5 rounded-xl text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-moss)]"
              aria-label="IRON home"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--color-forest)] shadow-xs sm:h-9 sm:w-9">
                <img src={iconSrc} alt="IRON Logo" className="h-4.5 w-4.5 brightness-0 invert" />
              </span>
              <span className="flex flex-col leading-none">
                <span className="text-[17px] font-bold tracking-[-0.03em] text-[var(--color-forest)]">
                  IRON
                </span>
                <span className="mt-0.5 hidden text-[10px] font-medium tracking-[0.06em] text-[var(--color-text-secondary)] sm:block">
                  {isTpo
                    ? 'Admin Workspace'
                    : isCoordinator
                    ? 'Coordinator Desk'
                    : isHr
                    ? 'HR Evaluation'
                    : 'Campus Placements'}
                </span>
              </span>
            </button>
          </div>

          {/* Center: Compact Role-Specific Inline Navigation (Public, Coordinator, HR ONLY — never TPO) */}
          <div className="hidden md:flex items-center justify-center min-w-0">
            {isPublic && (
              <nav
                aria-label="Main navigation"
                className="flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] p-1"
              >
                {PUBLIC_NAV.map(({ label, view, icon: Icon }) => {
                  const active = currentView === view;
                  return (
                    <button
                      key={view}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onNavigate(view)}
                      className={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition-all ${
                        active
                          ? 'bg-[var(--color-forest)] text-white shadow-xs'
                          : 'text-[var(--color-text-secondary)] hover:bg-white hover:text-[var(--color-forest)]'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#F0EBCE]' : ''}`} />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </nav>
            )}

            {isCoordinator && (
              <nav
                aria-label="Coordinator navigation"
                className="flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] p-1"
              >
                {COORDINATOR_NAV.map(({ label, view, icon: Icon }) => {
                  const active = currentView === view;
                  return (
                    <button
                      key={view}
                      type="button"
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onNavigate(view)}
                      className={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition-all ${
                        active
                          ? 'bg-[var(--color-forest)] text-white shadow-xs'
                          : 'text-[var(--color-text-secondary)] hover:bg-white hover:text-[var(--color-forest)]'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 ${active ? 'text-[#F0EBCE]' : ''}`} />
                      <span>{label}</span>
                    </button>
                  );
                })}
                <span className="mx-1 h-4 w-px bg-[var(--color-border)]" aria-hidden="true" />
                <button
                  type="button"
                  aria-current={currentView === 'about' ? 'page' : undefined}
                  onClick={() => onNavigate('about')}
                  className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-all ${
                    currentView === 'about'
                      ? 'bg-white text-[var(--color-forest)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-forest)]'
                  }`}
                >
                  <Info className="h-3.5 w-3.5" />
                  <span>About</span>
                </button>
              </nav>
            )}

            {isHr && (
              <nav
                aria-label="HR navigation"
                className="flex items-center gap-1 rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] p-1"
              >
                <button
                  type="button"
                  aria-current={currentView === 'hr-dashboard' ? 'page' : undefined}
                  onClick={() => onNavigate('hr-dashboard')}
                  className={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-lg px-3.5 text-xs font-medium transition-all ${
                    currentView === 'hr-dashboard'
                      ? 'bg-[var(--color-forest)] text-white shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:bg-white hover:text-[var(--color-forest)]'
                  }`}
                >
                  <ClipboardCheck
                    className={`h-3.5 w-3.5 ${currentView === 'hr-dashboard' ? 'text-[#F0EBCE]' : ''}`}
                  />
                  <span>Evaluation console</span>
                </button>
                <span className="mx-0.5 h-4 w-px bg-[var(--color-border)]" aria-hidden="true" />
                <button
                  type="button"
                  aria-current={currentView === 'about' ? 'page' : undefined}
                  onClick={() => onNavigate('about')}
                  className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-xs font-medium transition-all ${
                    currentView === 'about'
                      ? 'bg-white text-[var(--color-forest)] shadow-xs'
                      : 'text-[var(--color-text-secondary)] hover:text-[var(--color-forest)]'
                  }`}
                >
                  <Info className="h-3.5 w-3.5" />
                  <span>About</span>
                </button>
              </nav>
            )}
          </div>

          {/* Right: Install CTA, Session Info & Primary Action */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            {currentUser && roleMeta && RoleIcon ? (
              <>
                <div className="hidden items-center gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] px-3 py-1.5 sm:flex">
                  <RoleIcon className="h-3.5 w-3.5 text-[var(--color-moss)]" />
                  <span className="text-[11px] font-semibold text-[var(--color-forest)] whitespace-nowrap">
                    {roleMeta.label}
                  </span>
                  <span className="h-3 w-px bg-[var(--color-border)]" aria-hidden="true" />
                  <span className="max-w-[150px] truncate text-xs text-[var(--color-text-secondary)]">
                    {currentUser.companyName || currentUser.username}
                  </span>
                </div>
                {isHr && (
                  <button
                    type="button"
                    onClick={() => onNavigate('about')}
                    aria-label="About IRON"
                    className={`flex h-10 w-10 items-center justify-center rounded-xl border transition-colors md:hidden ${
                      currentView === 'about'
                        ? 'border-[var(--color-forest)] bg-[var(--color-forest)] text-white'
                        : 'border-[var(--color-border)] bg-white text-[var(--color-text-secondary)] hover:text-[var(--color-forest)]'
                    }`}
                  >
                    <Info className="h-4 w-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-[var(--color-border)] bg-white px-3 text-xs font-medium text-[var(--color-text-primary)] transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 sm:h-9 sm:px-3.5"
                  title="Sign out"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className="iron-btn-primary inline-flex h-10 items-center gap-1.5 whitespace-nowrap shrink-0 px-3.5 text-xs sm:h-9 sm:px-4"
              >
                <span>Staff &amp; HR login</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </header>
      </div>

      {/* MOBILE FLOATING BOTTOM NAVIGATION DOCK — Tailored per role */}
      {/* Public: Drives | About | Login */}
      {isPublic && (
        <nav
          aria-label="Mobile navigation"
          className="fixed bottom-2.5 left-3 right-3 z-40 rounded-2xl border border-[var(--color-border)] bg-white/95 px-1.5 py-1.5 shadow-[0_10px_30px_-10px_rgba(31,43,36,0.22)] backdrop-blur-lg md:hidden"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="grid grid-cols-3 gap-1">
            {PUBLIC_NAV.map(({ shortLabel, view, icon: Icon }) => {
              const active = currentView === view;
              return (
                <button
                  key={view}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(view)}
                  className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--color-forest)] text-white'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span>{shortLabel}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenLogin}
              className="flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl bg-[var(--color-ivory)] px-1 py-1 text-[10px] font-semibold text-[var(--color-forest)] transition-colors hover:bg-[#E5DEC0]"
            >
              <ShieldCheck className="h-[18px] w-[18px]" />
              <span>Login</span>
            </button>
          </div>
        </nav>
      )}

      {/* Coordinator: Drive | Batches | About */}
      {isCoordinator && (
        <nav
          aria-label="Mobile coordinator navigation"
          className="fixed bottom-2.5 left-3 right-3 z-40 rounded-2xl border border-[var(--color-border)] bg-white/95 px-1.5 py-1.5 shadow-[0_10px_30px_-10px_rgba(31,43,36,0.22)] backdrop-blur-lg md:hidden"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="grid grid-cols-3 gap-1">
            {COORDINATOR_NAV.map(({ shortLabel, view, icon: Icon }) => {
              const active = currentView === view;
              return (
                <button
                  key={view}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(view)}
                  className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--color-forest)] text-white'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span>{shortLabel}</span>
                </button>
              );
            })}
            <button
              type="button"
              aria-current={currentView === 'about' ? 'page' : undefined}
              onClick={() => onNavigate('about')}
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors ${
                currentView === 'about'
                  ? 'bg-[var(--color-forest)] text-white'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]'
              }`}
            >
              <Info className="h-[18px] w-[18px]" />
              <span>About</span>
            </button>
          </div>
        </nav>
      )}

      {/* TPO: 4 Primary Tabs + More Drawer (No cramped horizontal scrolling strip!) */}
      {isTpo && (
        <nav
          aria-label="Mobile TPO navigation"
          className="fixed bottom-2.5 left-3 right-3 z-40 rounded-2xl border border-[var(--color-border)] bg-white/95 px-1.5 py-1.5 shadow-[0_10px_30px_-10px_rgba(31,43,36,0.22)] backdrop-blur-lg lg:hidden"
          style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
        >
          <div className="grid grid-cols-5 gap-1">
            {TPO_MOBILE_TABS.map(({ shortLabel, view, icon: Icon }) => {
              const active =
                currentView === view || (view === 'tpo-dashboard' && currentView === 'tpo-home');
              return (
                <button
                  key={view}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(view)}
                  className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors ${
                    active
                      ? 'bg-[var(--color-forest)] text-white'
                      : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                  <span className="truncate max-w-full">{shortLabel}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onOpenTpoDrawer}
              className={`flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 text-[10px] font-semibold transition-colors ${
                ['tpo-global-analytics', 'tpo-expiry', 'tpo-security', 'about'].includes(currentView)
                  ? 'bg-[var(--color-ivory)] text-[var(--color-forest)]'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]'
              }`}
            >
              <MoreHorizontal className="h-[18px] w-[18px]" />
              <span>More</span>
            </button>
          </div>
        </nav>
      )}
    </>
  );
};
