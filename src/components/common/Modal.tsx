import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import iconSrc from '../../icon.svg';

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-2xl',
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    if (isOpen) {
      document.body.style.overflow = 'hidden';
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#1F2B24]/55 p-0 backdrop-blur-xs sm:items-center sm:p-5">
      <div
        className="fixed inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className={`relative z-10 flex max-h-[92dvh] w-full ${maxWidth} flex-col overflow-hidden rounded-t-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[0_24px_64px_-20px_rgba(31,43,36,0.35)] sm:max-h-[min(90vh,880px)] sm:rounded-xl`}
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border)] bg-[var(--color-page)] px-4 py-3.5 sm:gap-4 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#D4CCB0] bg-[var(--color-ivory)]">
              <img src={iconSrc} alt="IRON Logo" className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold tracking-tight text-[var(--color-forest)] truncate">
                {title}
              </h2>
              {subtitle && (
                <p className="mt-0.5 text-[11px] sm:text-xs leading-4 sm:leading-5 text-[var(--color-text-secondary)] line-clamp-2">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-border)]/60 hover:text-[var(--color-forest)] sm:h-9 sm:w-9"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto overscroll-contain p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">
          {children}
        </div>
      </div>
    </div>
  );
};
