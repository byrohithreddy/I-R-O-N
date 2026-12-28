import React, { useEffect, useState } from 'react';
import {
  Bell,
  BellOff,
  CheckCircle2,
  Download,
  AlertTriangle,
  Smartphone,
  ShieldAlert,
  Loader2,
  Share,
  PlusSquare,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import { isPushApiAvailable, isStandalonePWA, urlBase64ToUint8Array } from '../../utils/pwa';

interface LookedUpStudent {
  rollNumber: string;
  fullName: string;
  branch: string;
}

const REGISTRATION_DISCLAIMER =
  'By enabling IRON notifications, you agree to associate your roll number with this browser\'s notification subscription. Only one device can be registered per student. Registering a new device will replace the previous device. This registration does not create a student login account or verify ownership of the roll number. Notifications may contain recruitment-related announcements.';

type Step = 'idle' | 'roll_entry' | 'confirm' | 'registered';

export const NotificationRegistrationCard: React.FC = () => {
  const { isInstallable, isIOS, install } = usePWAInstall();
  const [standalone, setStandalone] = useState<boolean>(() => isStandalonePWA());
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const [pushConfigLoaded, setPushConfigLoaded] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );

  const [step, setStep] = useState<Step>('idle');
  const [rollNumber, setRollNumber] = useState('');
  const [lookedUp, setLookedUp] = useState<LookedUpStudent | null>(null);
  const [activeSubscription, setActiveSubscription] = useState<PushSubscription | null>(null);
  const [registeredRoll, setRegisteredRoll] = useState<string | null>(null);
  const [disclaimerAccepted, setDisclaimerAccepted] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(display-mode: standalone)');
    const syncMode = () => setStandalone(isStandalonePWA());
    syncMode();
    mq.addEventListener?.('change', syncMode);
    return () => mq.removeEventListener?.('change', syncMode);
  }, []);

  useEffect(() => {
    if (!standalone) return;

    let cancelled = false;
    (async () => {
      try {
        const cfg = await api.notifications.getConfig();
        if (!cancelled) {
          setPushEnabled(Boolean(cfg.pushEnabled && cfg.vapidPublicKey));
          setVapidPublicKey(cfg.vapidPublicKey || null);
        }
      } catch {
        if (!cancelled) {
          setPushEnabled(false);
          setVapidPublicKey(null);
        }
      } finally {
        if (!cancelled) setPushConfigLoaded(true);
      }

      if (isPushApiAvailable() && Notification.permission === 'granted') {
        try {
          const reg = await navigator.serviceWorker.getRegistration();
          const sub = await reg?.pushManager.getSubscription();
          if (!cancelled && sub) {
            setActiveSubscription(sub);
          }
        } catch {
          // ignore
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [standalone]);

  // Normal Browser: Show clean PWA install promotion — never block website usage!
  if (!standalone) {
    return (
      <section
        aria-label="Install IRON app"
        className="rounded-2xl border border-[var(--color-border)] bg-white p-4 sm:p-5"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--color-ivory)] text-[var(--color-forest)]">
              <Smartphone className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--color-forest)]">
                Install IRON for Placement Alerts
              </h2>
              <p className="mt-0.5 text-xs leading-5 text-[var(--color-text-secondary)]">
                You can browse and apply right here in your browser. To receive push notifications for
                new drives and round selections, install IRON as a standalone app.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isInstallable ? (
              <button
                type="button"
                onClick={install}
                className="iron-btn-primary inline-flex min-h-10 w-full items-center justify-center gap-2 px-4 text-xs sm:w-auto"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Install IRON App</span>
              </button>
            ) : isIOS ? (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                className="iron-btn-primary inline-flex min-h-10 w-full items-center justify-center gap-2 px-4 text-xs sm:w-auto"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Add to Home Screen</span>
              </button>
            ) : (
              <span className="inline-flex min-h-10 items-center rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] px-3 text-[11px] font-medium text-[var(--color-text-secondary)]">
                Use browser menu &rarr; Install app
              </span>
            )}
          </div>
        </div>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1F2B24]/55 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-[var(--color-border)] bg-white p-5 shadow-2xl">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-sm font-bold text-[var(--color-forest)]">
                  Install IRON on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close guide"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--color-text-secondary)] hover:bg-[var(--color-page)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-xs text-[var(--color-text-primary)]">
                <li className="flex items-start gap-2.5 rounded-xl bg-[var(--color-page)] p-3">
                  <Share className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-moss)]" />
                  <span>Tap <strong>Share</strong> in Safari&apos;s toolbar.</span>
                </li>
                <li className="flex items-start gap-2.5 rounded-xl bg-[var(--color-page)] p-3">
                  <PlusSquare className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-moss)]" />
                  <span>Tap <strong>Add to Home Screen</strong> and open IRON from there to enable alerts.</span>
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="iron-btn-primary mt-4 min-h-10 w-full text-xs"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </section>
    );
  }

  // Standalone PWA Mode: Full Web Push registration flow
  const handleStartEnable = async () => {
    setError(null);
    setNotice(null);

    if (!isPushApiAvailable()) {
      setError('This device does not support Web Push notifications in standalone mode.');
      return;
    }
    if (!pushEnabled || !vapidPublicKey) {
      setError('Push notifications are not configured on the server yet. Please check back later.');
      return;
    }

    setBusy(true);
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setError(
          'Notification permission was denied. You can re-enable it anytime in your device or browser app settings.'
        );
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      let sub = await registration.pushManager.getSubscription();
      if (!sub) {
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
        });
      }
      setActiveSubscription(sub);
      setStep('roll_entry');
    } catch (err: any) {
      setError(err?.message || 'Unable to enable notifications on this device.');
    } finally {
      setBusy(false);
    }
  };

  const handleLookupRoll = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleaned = rollNumber.trim().toUpperCase();
    if (!cleaned) {
      setError('Enter your college roll number.');
      return;
    }

    setBusy(true);
    try {
      const student = await api.notifications.lookup(cleaned);
      setLookedUp(student);
      setDisclaimerAccepted(false);
      setStep('confirm');
    } catch (err: any) {
      setError(err?.message || 'Roll number could not be found in Student Master DB.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRegister = async () => {
    if (!lookedUp || !activeSubscription || !disclaimerAccepted) return;
    setError(null);
    setNotice(null);

    setBusy(true);
    try {
      const json = activeSubscription.toJSON();
      await api.notifications.register({
        rollNumber: lookedUp.rollNumber,
        subscription: {
          endpoint: String(json.endpoint || activeSubscription.endpoint),
          keys: {
            p256dh: String(json.keys?.p256dh || ''),
            auth: String(json.keys?.auth || ''),
          },
        },
      });
      setRegisteredRoll(lookedUp.rollNumber);
      setStep('registered');
      setNotice('This device is now registered for IRON recruitment alerts.');
    } catch (err: any) {
      setError(err?.message || 'Registration failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisableNotifications = async () => {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (activeSubscription) {
        try {
          await api.notifications.unregister(activeSubscription.endpoint);
        } catch {
          // Proceed with local unsubscribe even if server already removed it
        }
        await activeSubscription.unsubscribe().catch(() => {});
      }
      setActiveSubscription(null);
      setRegisteredRoll(null);
      setLookedUp(null);
      setStep('idle');
      setNotice('Notifications have been disabled on this device.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Placement push notifications"
      className="rounded-2xl border border-[var(--color-border)] bg-white p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDF2EB] text-[var(--color-forest)]">
            <Bell className="h-5 w-5" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-[var(--color-forest)]">
              Placement Push Notifications
            </h2>
            <p className="mt-0.5 text-xs leading-5 text-[var(--color-text-secondary)]">
              Get alerts for new placement drives, upcoming reminders, round advancements, and
              maintenance notices. No student account required.
            </p>
          </div>
        </div>

        {activeSubscription && step !== 'roll_entry' && step !== 'confirm' && (
          <button
            type="button"
            disabled={busy}
            onClick={handleDisableNotifications}
            className="iron-btn-secondary inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 px-3.5 text-xs text-rose-700 hover:border-rose-200 hover:bg-rose-50"
          >
            <BellOff className="h-3.5 w-3.5" />
            <span>Disable alerts</span>
          </button>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span>{notice}</span>
        </div>
      )}

      {permission === 'denied' && (
        <div className="rounded-xl border border-[#E6D6A8] bg-[#FFFBEB] p-3 text-xs text-[#6B5016]">
          Notifications are currently blocked in your device or browser settings. Enable notification
          permissions for IRON in system settings, then reopen the app to register.
        </div>
      )}

      {!pushConfigLoaded ? (
        <div className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Checking notification availability...</span>
        </div>
      ) : !pushEnabled ? (
        <p className="rounded-xl bg-[var(--color-page)] px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)]">
          Push delivery is awaiting VAPID key setup on the deployment server. Once configured, you
          can register your roll number here.
        </p>
      ) : step === 'idle' ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            disabled={busy || permission === 'denied'}
            onClick={handleStartEnable}
            className="iron-btn-primary inline-flex min-h-10 items-center justify-center gap-2 px-4 text-xs"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bell className="h-3.5 w-3.5" />}
            <span>{activeSubscription ? 'Link / Update Roll Number' : 'Enable Notifications'}</span>
          </button>
          <span className="text-[11px] text-[var(--color-text-secondary)]">
            One active device per student roll number.
          </span>
        </div>
      ) : step === 'roll_entry' ? (
        <form onSubmit={handleLookupRoll} className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] p-3.5">
          <label className="block text-xs font-semibold text-[var(--color-text-primary)]">
            Enter your college roll number
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={rollNumber}
              onChange={(e) => setRollNumber(e.target.value.toUpperCase())}
              placeholder="e.g. 23XX1A0101"
              className="iron-input min-h-10 flex-1 px-3 font-mono text-xs uppercase"
              required
            />
            <button
              type="submit"
              disabled={busy}
              className="iron-btn-primary inline-flex min-h-10 items-center justify-center gap-1.5 px-4 text-xs"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Verify Record'}
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('idle');
                setError(null);
              }}
              className="iron-btn-secondary min-h-10 px-3 text-xs"
            >
              Cancel
            </button>
          </div>
        </form>
      ) : step === 'confirm' && lookedUp ? (
        <div className="space-y-3 rounded-xl border border-[var(--color-border)] bg-[var(--color-page)] p-4">
          <div className="grid grid-cols-1 gap-2 rounded-lg border border-[var(--color-border)] bg-white p-3 text-xs sm:grid-cols-3">
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
                Roll Number
              </span>
              <span className="font-mono font-semibold text-[var(--color-forest)]">
                {lookedUp.rollNumber}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
                Student Name
              </span>
              <span className="font-semibold text-[var(--color-text-primary)]">
                {lookedUp.fullName}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
                Branch
              </span>
              <span className="font-medium text-[var(--color-text-primary)]">
                {lookedUp.branch}
              </span>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-[#DDD4AD] bg-[var(--color-ivory)] p-3 text-[11px] leading-relaxed text-[#434F45]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--color-bronze-text)]" />
            <span>{REGISTRATION_DISCLAIMER}</span>
          </div>

          <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--color-text-primary)]">
            <input
              type="checkbox"
              checked={disclaimerAccepted}
              onChange={(e) => setDisclaimerAccepted(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-[#CBD4C7] accent-[#395144]"
            />
            <span>I understand this roll-number registration replaces any previous device and does not verify identity.</span>
          </label>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={busy || !disclaimerAccepted}
              onClick={handleConfirmRegister}
              className="iron-btn-primary inline-flex min-h-10 items-center justify-center gap-1.5 px-4 text-xs"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              <span>Confirm &amp; Register Device</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('roll_entry');
                setError(null);
              }}
              className="iron-btn-secondary min-h-10 px-3.5 text-xs"
            >
              Change Roll Number
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>
              Device registered for <strong className="font-mono">{registeredRoll || 'your roll number'}</strong>.
              Alerts will appear privately without confidential marks or scores.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStep('roll_entry')}
            className="text-xs font-semibold text-emerald-800 underline underline-offset-2"
          >
            Update
          </button>
        </div>
      )}
    </section>
  );
};
