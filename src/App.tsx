import React, { useState, useEffect } from 'react';
import { Github, ExternalLink } from 'lucide-react';
import { User } from './types';
import { ironStorage } from './services/storage';
import { api } from './services/api';
import { Header } from './components/layout/Header';
import { TpoSidebar } from './components/layout/TpoSidebar';
import iconSrc from './icon.svg';
import { LoginModal } from './components/auth/LoginModal';
import { PublicHome } from './components/public/PublicHome';
import { AboutIron } from './components/public/AboutIron';
import { TpoDashboard } from './components/tpo/TpoDashboard';
import { TpoDrives } from './components/tpo/TpoDrives';
import { TpoStudentMaster } from './components/tpo/TpoStudentMaster';
import { TpoPlacedStudents } from './components/tpo/TpoPlacedStudents';
import { TpoDriveAnalytics } from './components/tpo/TpoDriveAnalytics';
import { TpoGlobalAnalytics } from './components/tpo/TpoGlobalAnalytics';
import { TpoDataExpiry } from './components/tpo/TpoDataExpiry';
import { TpoSecurity } from './components/tpo/TpoSecurity';
import { CoordinatorView } from './components/coordinator/CoordinatorView';
import { HrEvaluationView } from './components/hr/HrEvaluationView';
import { OfflineIndicator } from './components/common/OfflineIndicator';
import {
  CurtainPhase,
  CurtainTransition,
  PageSkeleton,
  PageSkeletonVariant,
} from './components/common/MotionPrimitives';

const FOCUS_SYNC_MIN_INTERVAL_MS = 15_000;

export default function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(true);
  const [currentView, setCurrentView] = useState<string>('public-drives');

  const [selectedAnalyticsDriveId, setSelectedAnalyticsDriveId] = useState<string | undefined>();
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isTpoSidebarCollapsed, setIsTpoSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('iron_tpo_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [isTpoDrawerOpen, setIsTpoDrawerOpen] = useState(false);
  const [curtainPhase, setCurtainPhase] = useState<CurtainPhase>('idle');
  const [curtainDurations, setCurtainDurations] = useState({ closeMs: 340, openMs: 440 });
  const [isPageLoading, setIsPageLoading] = useState(false);
  const curtainTimersRef = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const pageLoadTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      curtainTimersRef.current.forEach(clearTimeout);
      if (pageLoadTimerRef.current) clearTimeout(pageLoadTimerRef.current);
    };
  }, []);

  const handleToggleTpoSidebar = () => {
    setIsTpoSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('iron_tpo_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const handleRefresh = () => {
    ironStorage.syncWithBackend().catch(() => {});
    setRefreshTick((prev) => prev + 1);
  };

  // Adaptive jittered background sync with visibility pause, error backoff, and focus throttle
  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const scheduleNextSync = () => {
      if (cancelled) return;
      if (timeoutId) clearTimeout(timeoutId);
      const delayMs = ironStorage.getNextPollDelayMs();
      timeoutId = setTimeout(async () => {
        if (cancelled) return;
        if (document.visibilityState === 'visible') {
          await ironStorage.syncWithBackend().catch(() => {});
        }
        scheduleNextSync();
      }, delayMs);
    };

    // Restore persistent 24-hour session from HttpOnly server cookie before first sync
    const restoreSessionAndSync = async () => {
      try {
        sessionStorage.removeItem('iron_auth_token');
        sessionStorage.removeItem('iron_active_user');
      } catch {
        // ignore storage errors
      }
      try {
        const res = await api.auth.getMe(true);
        if (!cancelled && res?.user) {
          setCurrentUser(res.user);
          if (res.user.role === 'TPO') {
            setCurrentView('tpo-dashboard');
          } else if (res.user.role === 'COORDINATOR') {
            setCurrentView('coordinator-dashboard');
          } else if (res.user.role === 'HR') {
            setCurrentView('hr-dashboard');
          }
          api.sync.reset();
        }
      } catch {
        // No active valid session (or revoked/expired handled by event listener)
      } finally {
        if (!cancelled) {
          setIsRestoringSession(false);
        }
      }
      if (!cancelled) {
        ironStorage
          .syncWithBackend()
          .catch(() => {})
          .finally(() => {
            scheduleNextSync();
          });
      }
    };

    restoreSessionAndSync();

    // Throttled sync when returning to tab or focusing window
    const handleFocusOrVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const elapsed = Date.now() - ironStorage.getLastSyncAttemptAt();
      if (elapsed >= FOCUS_SYNC_MIN_INTERVAL_MS) {
        ironStorage
          .syncWithBackend()
          .catch(() => {})
          .finally(() => {
            scheduleNextSync();
          });
      }
    };

    window.addEventListener('focus', handleFocusOrVisible);
    document.addEventListener('visibilitychange', handleFocusOrVisible);

    // Subscribe to state updates when mutations occur
    const unsubscribe = ironStorage.subscribe(() => {
      setRefreshTick((prev) => prev + 1);
    });

    // Listen for session revocation / deactivated drive session termination events
    const handleSessionExpired = (e: CustomEvent<{ message?: string }>) => {
      const msg =
        e.detail?.message ||
        'Your session has ended because this drive has been marked as completed or cancelled.';
      ironStorage.resetSyncState();
      setSessionNotice(msg);
      setCurrentUser(null);
      setCurrentView('public-drives');
      setIsLoginOpen(true);
    };
    window.addEventListener('iron:session-expired', handleSessionExpired as EventListener);

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
      window.removeEventListener('focus', handleFocusOrVisible);
      document.removeEventListener('visibilitychange', handleFocusOrVisible);
      window.removeEventListener('iron:session-expired', handleSessionExpired as EventListener);
      unsubscribe();
    };
  }, []);

  // Enforce strict 24-hour client expiry timer synchronized to server-issued exp claim
  useEffect(() => {
    if (!currentUser?.exp) return;
    const msRemaining = currentUser.exp * 1000 - Date.now();
    const expireNow = () => {
      void api.auth.logout();
      ironStorage.resetSyncState();
      setCurrentUser(null);
      setCurrentView('public-drives');
      setSessionNotice('Your 24-hour session has expired. Please sign in again.');
      setIsLoginOpen(true);
    };
    if (msRemaining <= 0) {
      expireNow();
      return;
    }
    const timer = setTimeout(expireNow, Math.min(msRemaining, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [currentUser?.exp]);

  const handleLoginSuccess = (user: User) => {
    ironStorage.resetSyncState();
    setCurrentUser(user);
    if (user.role === 'TPO') {
      setCurrentView('tpo-dashboard');
    } else if (user.role === 'COORDINATOR') {
      setCurrentView('coordinator-dashboard');
    } else if (user.role === 'HR') {
      setCurrentView('hr-dashboard');
    }
    ironStorage.syncWithBackend().catch(() => {});
  };

  const handleLogout = () => {
    void api.auth.logout();
    ironStorage.resetSyncState();
    setCurrentUser(null);
    setCurrentView('public-drives');
    ironStorage.syncWithBackend().catch(() => {});
  };

  const prefersReducedMotion = () =>
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const triggerPageSkeleton = () => {
    if (prefersReducedMotion()) return;
    const isCompact = typeof window !== 'undefined' && window.innerWidth < 640;
    if (pageLoadTimerRef.current) clearTimeout(pageLoadTimerRef.current);
    setIsPageLoading(true);
    pageLoadTimerRef.current = setTimeout(
      () => {
        setIsPageLoading(false);
      },
      isCompact ? 170 : 220
    );
  };

  const getSkeletonVariantForView = (view: string): PageSkeletonVariant => {
    if (view === 'tpo-global-analytics' || view === 'tpo-analytics') return 'analytics';
    if (view === 'tpo-students' || view === 'tpo-placements' || view === 'tpo-expiry') return 'table';
    if (view === 'tpo-security') return 'form';
    if (view === 'public-drives' || view === 'tpo-drives') return 'cards';
    return 'dashboard';
  };

  const handleNavigate = (view: string, driveId?: string) => {
    setIsTpoDrawerOpen(false);
    if (view === 'tpo-analytics' && driveId) {
      setSelectedAnalyticsDriveId(driveId);
    }

    const reduced = prefersReducedMotion();

    // Curtain Transition for every user clicking on About IRON
    if (view === 'about' && currentView !== 'about') {
      if (reduced) {
        setCurrentView('about');
        window.scrollTo({ top: 0, behavior: 'auto' });
        return;
      }
      const isCompact = typeof window !== 'undefined' && window.innerWidth < 640;
      const closeMs = isCompact ? 280 : 340;
      const openMs = isCompact ? 360 : 440;
      setCurtainDurations({ closeMs, openMs });

      curtainTimersRef.current.forEach(clearTimeout);
      curtainTimersRef.current = [];
      if (pageLoadTimerRef.current) clearTimeout(pageLoadTimerRef.current);
      setIsPageLoading(false);
      setCurtainPhase('closing');

      const swapTimer = setTimeout(() => {
        setCurrentView('about');
        window.scrollTo({ top: 0, behavior: 'auto' });
        setCurtainPhase('opening');
      }, closeMs + 20);

      const doneTimer = setTimeout(() => {
        setCurtainPhase('idle');
      }, closeMs + openMs + 60);

      curtainTimersRef.current.push(swapTimer, doneTimer);
      return;
    }

    if (view !== currentView) {
      triggerPageSkeleton();
    }
    setCurrentView(view);
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  const drives = ironStorage.getDrives();
  const isTpo = currentUser?.role === 'TPO';
  const mainBottomPad = isTpo
    ? 'pb-24 lg:pb-8'
    : currentUser?.role === 'HR'
    ? 'pb-8'
    : 'pb-24 md:pb-8';

  if (isRestoringSession) {
    return <PageSkeleton variant="app" />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-page)] font-sans text-[var(--color-text-primary)] overflow-x-clip">
      {/* Slim Detached Floating Top Bar */}
      <Header
        currentUser={currentUser}
        currentView={currentView}
        onNavigate={handleNavigate}
        onOpenLogin={() => setIsLoginOpen(true)}
        onLogout={handleLogout}
        onOpenTpoDrawer={isTpo ? () => setIsTpoDrawerOpen(true) : undefined}
      />

      {/* Main Workspace Frame (TPO gets detached Left Sidebar; Public/Coordinator/HR get full clean canvas) */}
      <div
        className={`flex-1 w-full max-w-[1440px] mx-auto px-3.5 sm:px-6 lg:px-8 pt-5 sm:pt-6 ${mainBottomPad} ${
          isTpo ? 'flex items-start gap-5 lg:gap-6' : ''
        }`}
      >
        {isTpo && currentUser && (
          <TpoSidebar
            currentUser={currentUser}
            currentView={currentView}
            collapsed={isTpoSidebarCollapsed}
            onToggleCollapse={handleToggleTpoSidebar}
            onNavigate={handleNavigate}
            onLogout={handleLogout}
            isMobileOpen={isTpoDrawerOpen}
            onCloseMobile={() => setIsTpoDrawerOpen(false)}
          />
        )}

        <main className="app-main flex-1 min-w-0 w-full">
          {isPageLoading && currentView !== 'about' ? (
            <PageSkeleton variant={getSkeletonVariantForView(currentView)} />
          ) : (
            <div key={currentView} className="iron-page-enter">
              {/* ABOUT VIEW (Available to all users) */}
              {currentView === 'about' && <AboutIron />}

              {/* PUBLIC VIEWS */}
              {!currentUser && currentView !== 'about' && (
                <PublicHome
                  onOpenLogin={() => setIsLoginOpen(true)}
                  onRefresh={handleRefresh}
                />
              )}

              {/* TPO ADMIN VIEWS */}
              {currentUser && currentUser.role === 'TPO' && currentView !== 'about' && (
                <>
                  {(currentView === 'tpo-dashboard' || currentView === 'tpo-home') && (
                    <TpoDashboard
                      onNavigate={(v, dId) => handleNavigate(v, dId)}
                      onCreateDrive={() => handleNavigate('tpo-drives')}
                    />
                  )}
                  {currentView === 'tpo-drives' && (
                    <TpoDrives
                      initialDriveId={selectedAnalyticsDriveId}
                      onNavigateToAnalytics={(dId) => {
                        setSelectedAnalyticsDriveId(dId);
                        handleNavigate('tpo-analytics', dId);
                      }}
                      onRefresh={handleRefresh}
                    />
                  )}
                  {currentView === 'tpo-students' && (
                    <TpoStudentMaster onRefresh={handleRefresh} />
                  )}
                  {currentView === 'tpo-placements' && (
                    <TpoPlacedStudents onRefresh={handleRefresh} />
                  )}
                  {currentView === 'tpo-global-analytics' && (
                    <TpoGlobalAnalytics
                      onNavigateToDrive={(dId) => handleNavigate('tpo-analytics', dId)}
                    />
                  )}
                  {currentView === 'tpo-analytics' && (
                    <TpoDriveAnalytics
                      initialDriveId={selectedAnalyticsDriveId}
                      onBack={() => handleNavigate('tpo-drives')}
                    />
                  )}
                  {currentView === 'tpo-expiry' && (
                    <TpoDataExpiry onRefresh={handleRefresh} />
                  )}
                  {currentView === 'tpo-security' && (
                    <TpoSecurity onLogout={handleLogout} />
                  )}
                </>
              )}

              {/* COORDINATOR VIEWS */}
              {currentUser && currentUser.role === 'COORDINATOR' && currentView !== 'about' && (
                <CoordinatorView
                  currentUser={currentUser}
                  currentView={currentView}
                  onRefresh={handleRefresh}
                  refreshTick={refreshTick}
                />
              )}

              {/* COMPANY HR VIEWS */}
              {currentUser && currentUser.role === 'HR' && currentView !== 'about' && (
                <HrEvaluationView
                  currentUser={currentUser}
                  onRefresh={handleRefresh}
                  refreshTick={refreshTick}
                />
              )}
            </div>
          )}
        </main>
      </div>

      {/* Minimal Footer */}
      <footer className="hidden md:block border-t border-[var(--color-border)] bg-[var(--color-surface)] py-6 text-xs text-[var(--color-text-secondary)]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <img src={iconSrc} alt="IRON Logo" className="h-4 w-4" />
            <span className="font-bold tracking-tight text-[var(--color-forest)]">IRON</span>
            <span className="text-[var(--color-bronze)]" aria-hidden="true">·</span>
            <span>Integrated Recruitment Operations Navigator</span>
          </div>

          <div className="flex items-center gap-4 text-[11px]">
            <a
              href="https://github.com/byrohithreddy/I-R-O-N"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 font-medium text-[var(--color-text-primary)] hover:text-[var(--color-forest)] transition-colors"
            >
              <Github className="w-3.5 h-3.5 text-[var(--color-moss)]" />
              <span>System Architecture</span>
              <ExternalLink className="w-3 h-3 text-[var(--color-text-secondary)]" />
            </a>
            <span className="text-[var(--color-border)]" aria-hidden="true">·</span>
            <button
              type="button"
              onClick={() => handleNavigate('about')}
              className="hover:text-[var(--color-forest)] transition-colors"
            >
              About IRON
            </button>
          </div>
        </div>
      </footer>

      {/* Staff Login Modal */}
      <LoginModal
        isOpen={isLoginOpen}
        onClose={() => {
          setIsLoginOpen(false);
          setSessionNotice(null);
        }}
        onLoginSuccess={handleLoginSuccess}
        drives={drives}
        sessionNotice={sessionNotice}
        onClearNotice={() => setSessionNotice(null)}
      />

      {/* Non-intrusive standalone PWA offline status banner */}
      <OfflineIndicator />

      {/* Curtain Transition overlay for About IRON */}
      <CurtainTransition
        phase={curtainPhase}
        closeDurationMs={curtainDurations.closeMs}
        openDurationMs={curtainDurations.openMs}
      />
    </div>
  );
}
