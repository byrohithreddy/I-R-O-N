import React, { useState } from 'react';
import { Download, Share, PlusSquare, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  className = '',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // Automatically hide once running in standalone installed PWA mode
  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title="Install IRON app"
        className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#C9C09A] bg-[var(--color-ivory)] text-xs font-semibold text-[var(--color-forest)] transition-colors hover:bg-[#E5DEC0] ${
          compact ? 'h-10 px-2.5 sm:h-9 sm:px-3' : 'min-h-10 px-4 py-2'
        } ${className}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install IRON on iPhone or iPad"
          className={`inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#C9C09A] bg-[var(--color-ivory)] text-xs font-semibold text-[var(--color-forest)] transition-colors hover:bg-[#E5DEC0] ${
            compact ? 'h-10 px-2.5 sm:h-9 sm:px-3' : 'min-h-10 px-4 py-2'
          } ${className}`}
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span className={compact ? 'hidden sm:inline' : ''}>Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2B24]/55 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-[var(--color-border)] bg-white p-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-[var(--color-forest)]">
                    Install IRON on iPhone / iPad
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--color-text-secondary)]">
                    Install to launch standalone and enable placement push alerts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close instructions"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <ol className="mt-4 space-y-2.5 text-xs text-[var(--color-text-primary)]">
                <li className="flex items-start gap-2.5 rounded-xl bg-[var(--color-page)] p-3">
                  <Share className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-moss)]" />
                  <span>
                    Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-[var(--color-page)] p-3">
                  <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-moss)]" />
                  <span>
                    Scroll down and tap <strong>Add to Home Screen</strong>, then open IRON from your Home Screen.
                  </span>
                </li>
              </ol>

              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="iron-btn-primary mt-4 min-h-10 w-full text-xs"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
