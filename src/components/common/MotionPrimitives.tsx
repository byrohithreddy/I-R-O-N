import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import iconSrc from '../../icon.svg';

/* -------------------------------------------------------------------------- */
/* Device capability helper (detects fine-pointer hover devices vs touch)     */
/* -------------------------------------------------------------------------- */

export function useCanHover(): boolean {
  const [canHover, setCanHover] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)');
    const onChange = (event: MediaQueryListEvent) => setCanHover(event.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return canHover;
}

/* -------------------------------------------------------------------------- */
/* Animated Checkmark Tick (for buttons after an action completes)            */
/* -------------------------------------------------------------------------- */

interface TickIconProps {
  className?: string;
}

export const TickIcon: React.FC<TickIconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg
    viewBox="0 0 20 20"
    fill="none"
    aria-hidden="true"
    className={`iron-tick-pop shrink-0 ${className}`}
  >
    <path
      d="M4.5 10.5L8.2 14.2L15.8 6.2"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="iron-tick-path"
    />
  </svg>
);

export function useActionTick(durationMs = 1700) {
  const [tickedKey, setTickedKey] = useState<string | null>(null);

  useEffect(() => {
    if (!tickedKey) return;
    const timer = setTimeout(() => setTickedKey(null), durationMs);
    return () => clearTimeout(timer);
  }, [tickedKey, durationMs]);

  return {
    tickedKey,
    isTicked: (key = 'default') => tickedKey === key,
    triggerTick: (key = 'default') => setTickedKey(key),
    clearTick: () => setTickedKey(null),
  };
}

/* -------------------------------------------------------------------------- */
/* Gliding Tabs (pill or underline indicator powered by layoutId)             */
/* -------------------------------------------------------------------------- */

export interface SlidingTabItem<T extends string> {
  id: T;
  label: React.ReactNode;
  ariaLabel?: string;
}

interface SlidingTabsProps<T extends string> {
  items: readonly SlidingTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  layoutId: string;
  variant?: 'pill' | 'underline';
  size?: 'xs' | 'sm';
  className?: string;
  ariaLabel?: string;
}

export function SlidingTabs<T extends string>({
  items,
  value,
  onChange,
  layoutId,
  variant = 'pill',
  size = 'sm',
  className = '',
  ariaLabel,
}: SlidingTabsProps<T>) {
  const shouldReduceMotion = useReducedMotion();

  if (variant === 'underline') {
    return (
      <div
        role="tablist"
        aria-label={ariaLabel}
        className={`flex items-center gap-1 border-b border-[#DDE3DA] max-w-full overflow-x-auto iron-no-scrollbar pb-0.5 text-xs ${className}`}
      >
        {items.map((item) => {
          const active = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={item.ariaLabel}
              onClick={() => onChange(item.id)}
              className={`relative min-h-10 sm:min-h-0 px-3 py-2 font-medium whitespace-nowrap shrink-0 transition-colors [-webkit-tap-highlight-color:transparent] ${
                active ? 'text-[#395144] font-semibold' : 'text-[#525E54] hover:text-[#1F2B24]'
              }`}
            >
              <span className="relative z-10">{item.label}</span>
              {active && (
                <motion.span
                  layoutId={layoutId}
                  aria-hidden="true"
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 440, damping: 36 }
                  }
                  className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#395144] transform-gpu"
                />
              )}
            </button>
          );
        })}
      </div>
    );
  }

  const paddingClass =
    size === 'xs'
      ? 'min-h-8 sm:min-h-0 px-2.5 sm:px-2 py-1 text-[11px]'
      : 'min-h-9 sm:min-h-7 px-3 sm:px-2.5 py-1 text-xs';

  return (
    <div
      className={`max-w-full overflow-x-auto iron-no-scrollbar ${className}`}
    >
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="inline-flex items-center rounded-lg bg-[#EEF1EC] p-0.5 min-w-max"
      >
        {items.map((item) => {
          const active = item.id === value;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              aria-label={item.ariaLabel}
              onClick={() => onChange(item.id)}
              className={`relative rounded-md font-medium whitespace-nowrap shrink-0 transition-colors [-webkit-tap-highlight-color:transparent] ${paddingClass} ${
                active ? 'text-[#395144] font-semibold' : 'text-[#525E54] hover:text-[#1F2B24]'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={layoutId}
                  aria-hidden="true"
                  transition={
                    shouldReduceMotion
                      ? { duration: 0 }
                      : { type: 'spring', stiffness: 460, damping: 36 }
                  }
                  className="absolute inset-0 rounded-md bg-white shadow-2xs transform-gpu"
                />
              )}
              <span className="relative z-10">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Neutral Grey Shimmer Skeletons (for loading / rendering pages)             */
/* -------------------------------------------------------------------------- */

export type PageSkeletonVariant = 'app' | 'dashboard' | 'table' | 'analytics' | 'cards' | 'form';

interface PageSkeletonProps {
  variant?: PageSkeletonVariant;
}

const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`iron-skeleton rounded-md ${className}`} />
);

export const PageSkeleton: React.FC<PageSkeletonProps> = ({ variant = 'dashboard' }) => {
  if (variant === 'app') {
    return (
      <div
        role="status"
        aria-label="Loading workspace"
        className="min-h-screen bg-[var(--color-page)] flex flex-col"
      >
        <div className="h-16 border-b border-[var(--color-border)] bg-white px-4 sm:px-6 lg:px-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <SkeletonBlock className="h-8 w-8 rounded-lg" />
            <SkeletonBlock className="h-4 w-24" />
          </div>
          <div className="flex items-center gap-2.5">
            <SkeletonBlock className="h-8 w-20 rounded-lg hidden sm:block" />
            <SkeletonBlock className="h-8 w-24 rounded-lg" />
          </div>
        </div>

        <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-10 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[var(--color-border)] pb-4">
            <div className="space-y-2">
              <SkeletonBlock className="h-6 w-52" />
              <SkeletonBlock className="h-3.5 w-72 max-w-full" />
            </div>
            <SkeletonBlock className="h-9 w-32 rounded-lg" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="rounded-xl border border-[var(--color-border)] bg-white p-5 space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-2 flex-1">
                    <SkeletonBlock className="h-4 w-3/4" />
                    <SkeletonBlock className="h-3 w-1/2" />
                  </div>
                  <SkeletonBlock className="h-5 w-16" />
                </div>
                <div className="flex gap-2">
                  <SkeletonBlock className="h-5 w-20 rounded-full" />
                  <SkeletonBlock className="h-5 w-24" />
                </div>
                <div className="space-y-2 pt-3 border-t border-[var(--color-border)]">
                  <SkeletonBlock className="h-3 w-2/3" />
                  <SkeletonBlock className="h-3 w-1/2" />
                </div>
                <div className="flex justify-between pt-3 border-t border-[var(--color-border)]">
                  <SkeletonBlock className="h-7 w-20 rounded-lg" />
                  <SkeletonBlock className="h-7 w-20 rounded-lg" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div role="status" aria-label="Loading page" className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#DDE3DA] pb-4">
        <div className="space-y-2">
          <SkeletonBlock className="h-6 w-48" />
          <SkeletonBlock className="h-3.5 w-72 max-w-full" />
        </div>
        <div className="flex items-center gap-2">
          <SkeletonBlock className="h-9 w-24 rounded-lg" />
          <SkeletonBlock className="h-9 w-28 rounded-lg" />
        </div>
      </div>

      {(variant === 'dashboard' || variant === 'analytics') && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="rounded-xl border border-[#DDE3DA] bg-white p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <SkeletonBlock className="h-3 w-24" />
                <SkeletonBlock className="h-4 w-4 rounded" />
              </div>
              <SkeletonBlock className="h-7 w-16" />
              <SkeletonBlock className="h-2.5 w-20" />
            </div>
          ))}
        </div>
      )}

      {variant === 'analytics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-[#DDE3DA] bg-white p-5 space-y-3">
            <SkeletonBlock className="h-4 w-40" />
            <SkeletonBlock className="h-52 w-full rounded-lg" />
          </div>
          <div className="rounded-xl border border-[#DDE3DA] bg-white p-5 space-y-3">
            <SkeletonBlock className="h-4 w-44" />
            <SkeletonBlock className="h-52 w-full rounded-lg" />
          </div>
        </div>
      )}

      {variant === 'cards' && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="rounded-xl border border-[#DDE3DA] bg-white p-5 space-y-3">
              <SkeletonBlock className="h-4 w-2/3" />
              <SkeletonBlock className="h-3 w-1/2" />
              <SkeletonBlock className="h-16 w-full rounded-lg" />
              <div className="flex justify-between">
                <SkeletonBlock className="h-7 w-20 rounded-lg" />
                <SkeletonBlock className="h-7 w-20 rounded-lg" />
              </div>
            </div>
          ))}
        </div>
      )}

      {variant === 'form' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-xl border border-[#DDE3DA] bg-white p-5 space-y-4">
            <SkeletonBlock className="h-5 w-40" />
            <SkeletonBlock className="h-10 w-full rounded-lg" />
            <SkeletonBlock className="h-10 w-full rounded-lg" />
            <SkeletonBlock className="h-10 w-full rounded-lg" />
            <SkeletonBlock className="h-9 w-36 rounded-lg" />
          </div>
          <div className="rounded-xl border border-[#DDE3DA] bg-white p-5 space-y-3">
            <SkeletonBlock className="h-5 w-32" />
            <SkeletonBlock className="h-24 w-full rounded-lg" />
            <SkeletonBlock className="h-16 w-full rounded-lg" />
          </div>
        </div>
      )}

      {(variant === 'dashboard' || variant === 'table') && (
        <div className="rounded-xl border border-[#DDE3DA] bg-white p-4 sm:p-5 space-y-3 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <SkeletonBlock className="h-9 w-full sm:w-64 rounded-lg" />
            <SkeletonBlock className="h-8 w-full sm:w-56 rounded-lg" />
          </div>
          <div className="space-y-2.5 pt-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="grid grid-cols-2 sm:grid-cols-4 gap-3 py-2 border-b border-[#EEF1EC] last:border-b-0"
              >
                <SkeletonBlock className="h-4 w-full max-w-28" />
                <SkeletonBlock className="h-4 w-full hidden sm:block" />
                <SkeletonBlock className="h-4 w-20 hidden sm:block" />
                <SkeletonBlock className="h-4 w-16 ml-auto" />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* Curtain Transition Overlay (for every user navigating to About IRON)       */
/* -------------------------------------------------------------------------- */

export type CurtainPhase = 'idle' | 'closing' | 'opening';

interface CurtainTransitionProps {
  phase: CurtainPhase;
  closeDurationMs?: number;
  openDurationMs?: number;
}

export const CurtainTransition: React.FC<CurtainTransitionProps> = ({
  phase,
  closeDurationMs = 340,
  openDurationMs = 440,
}) => {
  const shouldReduceMotion = useReducedMotion();

  if (shouldReduceMotion) return null;

  const panelTransition = {
    duration: (phase === 'closing' ? closeDurationMs : openDurationMs) / 1000,
    ease: [0.76, 0, 0.24, 1] as const,
  };

  return (
    <AnimatePresence>
      {phase !== 'idle' && (
        <div
          aria-hidden="true"
          className="fixed inset-0 h-[100dvh] w-full z-[100] pointer-events-none flex overflow-hidden"
        >
          {/* Left Curtain Panel */}
          <motion.div
            initial={{ x: '-100%' }}
            animate={{ x: phase === 'closing' ? '0%' : '-100%' }}
            exit={{ x: '-100%' }}
            transition={panelTransition}
            className="h-full w-1/2 bg-[#395144] border-r border-[#AA8B56]/70 sm:shadow-2xl transform-gpu"
          />
          {/* Right Curtain Panel */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: phase === 'closing' ? '0%' : '100%' }}
            exit={{ x: '100%' }}
            transition={panelTransition}
            className="h-full w-1/2 bg-[#395144] border-l border-[#AA8B56]/70 sm:shadow-2xl transform-gpu"
          />
          {/* Centered Brand Mark while curtain meets */}
          <motion.div
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{
              opacity: phase === 'closing' ? 1 : 0,
              scale: phase === 'closing' ? 1 : 1.05,
            }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-[max(1rem,env(safe-area-inset-left))] pb-[env(safe-area-inset-bottom)] text-[#F0EBCE] transform-gpu"
          >
            <div className="flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-xl border border-[#AA8B56]/60 bg-[#F0EBCE]">
              <img src={iconSrc} alt="" className="h-6 w-6 sm:h-7 sm:w-7" />
            </div>
            <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.24em] sm:tracking-[0.26em]">
              About IRON
            </span>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
