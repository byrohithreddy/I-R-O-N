import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  History,
  Lock,
  RefreshCw,
  LogOut,
  Info,
  Check,
  X,
  Bell,
} from 'lucide-react';
import { api } from '../../services/api';
import { ConfirmDialog } from '../common/ConfirmDialog';
import { TickIcon } from '../common/MotionPrimitives';

interface PasswordChangeLog {
  id: string;
  user_id: string;
  username: string;
  ip_address: string;
  user_agent: string;
  status: string;
  created_at: string;
}

interface TpoSecurityProps {
  onLogout: () => void;
}

export const TpoSecurity: React.FC<TpoSecurityProps> = ({ onLogout }) => {
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');

  const [showOldPassword, setShowOldPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [successInfo, setSuccessInfo] = useState<{ message: string; countdown: number } | null>(null);

  const [logs, setLogs] = useState<PasswordChangeLog[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);
  const [notifyStats, setNotifyStats] = useState<{ activeSubscriptions: number; pendingOutbox: number } | null>(null);
  const [showMaintConfirm, setShowMaintConfirm] = useState(false);
  const [isSendingMaint, setIsSendingMaint] = useState(false);
  const [maintNotice, setMaintNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Password complexity checks (Strict: At least 8 characters with letters, numbers, and symbols)
  const hasMinLength = newPassword.length >= 8;
  const hasLetter = /[a-zA-Z]/.test(newPassword);
  const hasNumber = /[0-9]/.test(newPassword);
  const hasSymbol = /[^a-zA-Z0-9]/.test(newPassword);
  const isDifferentFromOld = oldPassword ? newPassword !== oldPassword : true;
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmNewPassword;

  const isPasswordValid = hasMinLength && hasLetter && hasNumber && hasSymbol;
  const canSubmit =
    oldPassword.trim().length > 0 &&
    isPasswordValid &&
    passwordsMatch &&
    isDifferentFromOld &&
    !isSubmitting;

  // Strength score (0 to 4)
  const strengthScore = [hasMinLength, hasLetter, hasNumber, hasSymbol].filter(Boolean).length;
  const strengthLabels = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong'];
  const strengthColors = [
    'bg-[#E2E7DF] text-[#525E54]',
    'bg-rose-500 text-white',
    'bg-amber-500 text-white',
    'bg-blue-500 text-white',
    'bg-emerald-600 text-white',
  ];

  // Fetch security audit logs
  const fetchLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const res = await api.security.getLogs();
      setLogs(res.logs || []);
    } catch {
      // Non-blocking for log fetch
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const fetchNotifyStats = async () => {
    try {
      const stats = await api.notifications.getStats();
      setNotifyStats(stats);
    } catch {
      // Non-blocking
    }
  };

  const handleSendMaintenanceAlert = async () => {
    setShowMaintConfirm(false);
    setMaintNotice(null);
    setIsSendingMaint(true);
    try {
      const res = await api.notifications.sendMaintenance();
      setMaintNotice({
        type: 'ok',
        text: res.alreadySent
          ? 'This maintenance alert was already queued just now. Each device receives only one notification per alert.'
          : res.queued
            ? 'Scheduled maintenance notification queued for all active standalone PWA devices.'
            : 'Maintenance event recorded in outbox. Bind the IRON_NOTIFY worker to deliver Web Push alerts.',
      });
      await fetchNotifyStats();
    } catch (err: any) {
      setMaintNotice({
        type: 'err',
        text: err?.message || 'Unable to queue maintenance notification.',
      });
    } finally {
      setIsSendingMaint(false);
    }
  };

  useEffect(() => {
    fetchLogs();
    fetchNotifyStats();
  }, []);

  // Handle countdown on success
  useEffect(() => {
    if (!successInfo) return;

    if (successInfo.countdown <= 0) {
      onLogout();
      return;
    }

    const timer = setInterval(() => {
      setSuccessInfo((prev) => (prev ? { ...prev, countdown: prev.countdown - 1 } : null));
    }, 1000);

    return () => clearInterval(timer);
  }, [successInfo, onLogout]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!oldPassword.trim()) {
      setErrorMessage('Please enter your current password.');
      return;
    }

    if (!isPasswordValid) {
      setErrorMessage('New password must satisfy all strict complexity criteria (min. 8 chars, letters, numbers, and symbols).');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setErrorMessage('New password and confirmation do not match.');
      return;
    }

    if (oldPassword === newPassword) {
      setErrorMessage('New password must be different from your current password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await api.security.changePassword(oldPassword, newPassword, confirmNewPassword);
      setSuccessInfo({
        message: res.message || 'Password changed successfully. All active sessions have been invalidated.',
        countdown: 5,
      });
      setOldPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      fetchLogs();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to update password. Please check your current password and try again.');
      setShakeKey((k) => k + 1);
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatLogDate = (dateString: string) => {
    try {
      // SQLite datetime('now') returns UTC string e.g. "2026-10-14 14:20:00"
      const utcDate = new Date(dateString.replace(' ', 'T') + 'Z');
      if (isNaN(utcDate.getTime())) return dateString;
      return new Intl.DateTimeFormat('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'medium',
        timeZone: 'Asia/Kolkata',
      }).format(utcDate) + ' (IST)';
    } catch {
      return dateString;
    }
  };

  const simplifyUserAgent = (ua: string) => {
    if (!ua) return 'Web Client';
    if (ua.includes('Chrome')) return 'Chrome Browser';
    if (ua.includes('Firefox')) return 'Firefox Browser';
    if (ua.includes('Safari')) return 'Safari Browser';
    if (ua.includes('Edge')) return 'Edge Browser';
    return ua.slice(0, 30);
  };

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Top Header */}
      <div className="border-b border-[#DDE3DA] pb-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-[#395144]">Security settings</h1>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                Active Protection
              </span>
            </div>
            <p className="text-xs text-[#525E54] mt-1">
              Manage your TPO account security. Configure privileged access controls and institutional credentials.
            </p>
          </div>
        </div>
      </div>

      {/* Success Modal / Banner */}
      {successInfo && (
        <div className="p-5 bg-emerald-50 border-2 border-emerald-500/50 rounded-xl shadow-sm">
          <div className="flex items-start gap-3.5">
            <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="text-sm font-bold text-emerald-950">
                Password Successfully Updated
              </h3>
              <p className="text-xs text-emerald-800 mt-1 leading-relaxed">
                {successInfo.message}
              </p>
              <div className="mt-3 flex items-center gap-3">
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-[#395144] hover:bg-[#4E6C50] rounded-lg shadow-sm transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign In With New Password Now
                </button>
                <span className="text-xs text-emerald-700 font-medium">
                  Auto-redirecting in {successInfo.countdown}s...
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Grid: Form & Security Notes */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left 2 Cols: Change Password Form */}
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-[#DDE3DA] rounded-xl p-5 sm:p-6 shadow-xs">
            <div className="flex items-center gap-2.5 pb-4 border-b border-[#E6EBE4]">
              <div className="w-8 h-8 rounded-lg bg-[#EEF1EC] flex items-center justify-center text-[#3E4A40]">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#395144]">Change Password</h2>
                <p className="text-xs text-[#525E54]">
                  Enter your current password to authorize this change.
                </p>
              </div>
            </div>

            {errorMessage && (
              <div
                key={`sec-err-${shakeKey}`}
                className="iron-shake mt-4 p-3 bg-rose-50 border border-rose-200 rounded-lg flex items-start gap-2.5 text-xs text-rose-800"
              >
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1 font-medium">{errorMessage}</div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              {/* Field 1: Old Password */}
              <div key={`old-pw-${shakeKey}`} className={errorMessage && shakeKey > 0 ? 'iron-shake' : ''}>
                <label className="block text-xs font-semibold text-[#1F2B24] mb-1.5">
                  Old password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showOldPassword ? 'text' : 'password'}
                    value={oldPassword}
                    onChange={(e) => {
                      setOldPassword(e.target.value);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="Enter your current password"
                    required
                    disabled={isSubmitting || !!successInfo}
                    className={`w-full text-xs px-3 py-2.5 pr-10 rounded-lg border bg-white text-[#395144] placeholder-[#6B776D] focus:outline-none focus:ring-2 transition-colors disabled:opacity-50 ${
                      errorMessage && shakeKey > 0
                        ? 'border-rose-400 focus:ring-rose-300 focus:border-rose-500'
                        : 'border-[#CBD4C7] focus:ring-[#4E6C50] focus:border-[#4E6C50]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowOldPassword(!showOldPassword)}
                    tabIndex={-1}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B776D] hover:text-[#525E54] p-1"
                    aria-label={showOldPassword ? 'Hide password' : 'Show password'}
                  >
                    {showOldPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Field 2: New Password */}
              <div>
                <label className="block text-xs font-semibold text-[#1F2B24] mb-1.5">
                  New password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter a new password"
                    required
                    disabled={isSubmitting || !!successInfo}
                    className="w-full text-xs px-3 py-2.5 pr-10 rounded-lg border border-[#CBD4C7] bg-white text-[#395144] placeholder-[#6B776D] focus:outline-none focus:ring-2 focus:ring-[#4E6C50] focus:border-[#4E6C50] transition-colors disabled:opacity-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword(!showNewPassword)}
                    tabIndex={-1}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B776D] hover:text-[#525E54] p-1"
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  >
                    {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                {/* Password Strength Meter */}
                {newPassword.length > 0 && (
                  <div className="mt-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#525E54]">Password strength:</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${strengthColors[strengthScore]}`}>
                        {strengthLabels[strengthScore]}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 h-1.5">
                      {[1, 2, 3, 4].map((step) => (
                        <div
                          key={step}
                          className={`rounded-full transition-all duration-300 ${
                            strengthScore >= step
                              ? strengthScore === 4
                                ? 'bg-emerald-500'
                                : strengthScore === 3
                                ? 'bg-blue-500'
                                : strengthScore === 2
                                ? 'bg-amber-500'
                                : 'bg-rose-500'
                              : 'bg-[#E2E7DF]'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Password Criteria Checklist */}
                <div className="mt-3 p-3 bg-[#F6F7F4] border border-[#DDE3DA] rounded-lg space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#3E4A40]">Strict Password Requirements:</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px]">
                    <div className={`flex items-center gap-1.5 ${hasMinLength ? 'text-emerald-700 font-medium' : 'text-[#525E54]'}`}>
                      {hasMinLength ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <div className="w-3.5 h-3.5 rounded-full border border-[#CBD4C7] flex items-center justify-center text-[9px] text-[#6B776D]">•</div>}
                      At least 8 characters
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasLetter ? 'text-emerald-700 font-medium' : 'text-[#525E54]'}`}>
                      {hasLetter ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <div className="w-3.5 h-3.5 rounded-full border border-[#CBD4C7] flex items-center justify-center text-[9px] text-[#6B776D]">•</div>}
                      Includes letters (a-z, A-Z)
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasNumber ? 'text-emerald-700 font-medium' : 'text-[#525E54]'}`}>
                      {hasNumber ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <div className="w-3.5 h-3.5 rounded-full border border-[#CBD4C7] flex items-center justify-center text-[9px] text-[#6B776D]">•</div>}
                      Includes numbers (0-9)
                    </div>
                    <div className={`flex items-center gap-1.5 ${hasSymbol ? 'text-emerald-700 font-medium' : 'text-[#525E54]'}`}>
                      {hasSymbol ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <div className="w-3.5 h-3.5 rounded-full border border-[#CBD4C7] flex items-center justify-center text-[9px] text-[#6B776D]">•</div>}
                      Includes symbols (!@#$%...)
                    </div>
                  </div>
                  {oldPassword && newPassword && !isDifferentFromOld && (
                    <div className="pt-1 text-[11px] text-rose-600 flex items-center gap-1">
                      <X className="w-3.5 h-3.5" />
                      Must not match current password
                    </div>
                  )}
                </div>
              </div>

              {/* Field 3: Confirm New Password */}
              <div>
                <label className="block text-xs font-semibold text-[#1F2B24] mb-1.5">
                  Confirm new password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Re-enter the new password"
                    required
                    disabled={isSubmitting || !!successInfo}
                    className={`w-full text-xs px-3 py-2.5 pr-10 rounded-lg border bg-white text-[#395144] placeholder-[#6B776D] focus:outline-none focus:ring-2 transition-colors disabled:opacity-50 ${
                      confirmNewPassword.length > 0
                        ? passwordsMatch
                          ? 'border-emerald-500 focus:ring-[#4E6C50] focus:border-[#4E6C50]'
                          : 'border-rose-400 focus:ring-rose-500 focus:border-rose-500'
                        : 'border-[#CBD4C7] focus:ring-[#4E6C50] focus:border-[#4E6C50]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                    tabIndex={-1}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6B776D] hover:text-[#525E54] p-1"
                    aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                  >
                    {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {confirmNewPassword.length > 0 && (
                  <div className="mt-1.5 text-[11px]">
                    {passwordsMatch ? (
                      <span className="text-emerald-700 flex items-center gap-1 font-medium">
                        <Check className="w-3.5 h-3.5" /> Passwords match
                      </span>
                    ) : (
                      <span className="text-rose-600 flex items-center gap-1 font-medium">
                        <X className="w-3.5 h-3.5" /> Passwords do not match
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Submit Button */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={!canSubmit && !successInfo}
                  className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold text-white rounded-lg shadow-sm transition-all focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#4E6C50] ${
                    successInfo
                      ? 'bg-emerald-700'
                      : 'bg-[#395144] hover:bg-[#4E6C50] disabled:bg-[#C6CFC3] disabled:cursor-not-allowed'
                  }`}
                >
                  {successInfo ? (
                    <>
                      <TickIcon className="w-4 h-4 text-white" />
                      Password Updated
                    </>
                  ) : isSubmitting ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Updating Password...
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      Change Password
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>

          {/* Password Change Audit Log Card */}
          <div className="bg-white border border-[#DDE3DA] rounded-xl p-5 sm:p-6 shadow-xs">
            <div className="flex items-center justify-between pb-4 border-b border-[#E6EBE4]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#EEF1EC] flex items-center justify-center text-[#3E4A40]">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#395144]">Password Change Audit Log</h2>
                  <p className="text-xs text-[#525E54]">
                    Audit trail of previous password update events and timestamps.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={fetchLogs}
                disabled={isLoadingLogs}
                className="p-1.5 text-[#6B776D] hover:text-[#3E4A40] hover:bg-[#EEF1EC] rounded-lg transition-colors"
                title="Refresh logs"
              >
                <RefreshCw className={`w-4 h-4 ${isLoadingLogs ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="mt-4">
              {isLoadingLogs && logs.length === 0 ? (
                <div className="space-y-2.5 py-2" role="status" aria-label="Loading security logs">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div key={idx} className="grid grid-cols-4 gap-3 py-2 border-b border-[#EEF1EC] last:border-b-0">
                      <div className="iron-skeleton h-3.5 rounded w-28" />
                      <div className="iron-skeleton h-3.5 rounded w-24" />
                      <div className="iron-skeleton h-3.5 rounded w-20" />
                      <div className="iron-skeleton h-3.5 rounded w-16 ml-auto" />
                    </div>
                  ))}
                </div>
              ) : logs.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#6B776D] bg-[#F6F7F4] rounded-lg border border-dashed border-[#DDE3DA]">
                  <History className="w-5 h-5 mx-auto mb-1 text-[#C5CFC1]" />
                  No previous password changes recorded.
                  <div className="text-[11px] text-[#6B776D] mt-0.5">
                    The initial institutional TPO credentials are in active use.
                  </div>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E6EBE4] text-[#525E54] font-medium">
                        <th className="py-2.5 pr-4 font-semibold">Date & Time</th>
                        <th className="py-2.5 px-4 font-semibold">Event</th>
                        <th className="py-2.5 px-4 font-semibold">Client / Device</th>
                        <th className="py-2.5 px-4 font-semibold">IP Address</th>
                        <th className="py-2.5 pl-4 text-right font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EBE4]">
                      {logs.map((log) => (
                        <tr key={log.id} className="hover:bg-[#F6F7F4] transition-colors">
                          <td className="py-3 pr-4 font-medium text-[#1F2B24] whitespace-nowrap">
                            {formatLogDate(log.created_at)}
                          </td>
                          <td className="py-3 px-4 text-[#3E4A40]">
                            Password Reset
                          </td>
                          <td className="py-3 px-4 text-[#525E54] whitespace-nowrap">
                            {simplifyUserAgent(log.user_agent)}
                          </td>
                          <td className="py-3 px-4 text-[#525E54] font-mono text-[11px]">
                            {log.ip_address}
                          </td>
                          <td className="py-3 pl-4 text-right">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <Check className="w-3 h-3 text-emerald-600" />
                              {log.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Col: Security Policies & Best Practices */}
        <div className="space-y-6">
          {/* Immediate Invalidation Advisory */}
          <div className="bg-[#FBF6E6] border border-[#CBB682] rounded-xl p-5">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#765B30] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-[#4A3615] uppercase tracking-wider">
                  Session Revocation Policy
                </h3>
                <p className="text-xs text-[#5C441B] mt-1 leading-relaxed">
                  Upon saving a new password, all active JWT sessions on all browsers, devices, and tabs will be
                  terminated immediately.
                </p>
                <div className="mt-3 p-2.5 bg-[#F0EBCE] rounded-lg text-[11px] text-[#4A3615] border border-[#DFD0A8] font-medium">
                  You will need to sign in immediately using your new password.
                </div>
              </div>
            </div>
          </div>

          {/* Institutional Guidelines */}
          <div className="bg-white border border-[#DDE3DA] rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#395144]">
              <Info className="w-4 h-4 text-emerald-600" />
              TPO Security Best Practices
            </div>
            <ul className="text-xs text-[#525E54] space-y-2 leading-relaxed">
              <li className="flex items-start gap-2">
                <span className="text-emerald-600 font-bold">•</span>
                <span>
                  <strong>Independent Staff Roles:</strong> Student Coordinators and Company HR partners possess isolated credentials. Never provide TPO admin login details to recruiters.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-600 font-bold">•</span>
                <span>
                  <strong>Periodic Rotation:</strong> We recommend updating your administrator password at the start of each academic placement season.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="text-emerald-600 font-bold">•</span>
                <span>
                  <strong>High Entropy:</strong> Incorporate uppercase, lowercase, numerals, and special characters.
                </span>
              </li>
            </ul>
          </div>

          {/* System Maintenance Push Notifications Card */}
          <div className="bg-white border border-[#DDE3DA] rounded-xl p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#395144]">
                <Bell className="w-4 h-4 text-[#4E6C50]" />
                <span>System Push Notifications</span>
              </div>
              <button
                type="button"
                onClick={fetchNotifyStats}
                className="p-1.5 text-[#6B776D] hover:text-[#395144] hover:bg-[#EEF1EC] rounded-lg transition-colors"
                title="Refresh subscription stats"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-xs text-[#525E54] leading-relaxed">
              Manually send the fixed privacy-safe notice (<em>&ldquo;IRON is undergoing scheduled maintenance.&rdquo;</em>)
              when needed. Each device receives only one notification per alert.
            </p>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-lg border border-[#E6EBE4] bg-[#F6F7F4] p-2.5">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6B776D]">
                  Active Devices
                </span>
                <span className="font-mono text-lg font-bold tabular-nums text-[#395144]">
                  {notifyStats ? notifyStats.activeSubscriptions : '—'}
                </span>
              </div>
              <div className="rounded-lg border border-[#E6EBE4] bg-[#F6F7F4] p-2.5">
                <span className="block text-[10px] font-semibold uppercase tracking-wider text-[#6B776D]">
                  Pending Outbox
                </span>
                <span className="font-mono text-lg font-bold tabular-nums text-[#395144]">
                  {notifyStats ? notifyStats.pendingOutbox : '—'}
                </span>
              </div>
            </div>

            {maintNotice && (
              <div
                className={`rounded-lg border p-2.5 text-[11px] ${
                  maintNotice.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {maintNotice.text}
              </div>
            )}

            <button
              type="button"
              disabled={isSendingMaint}
              onClick={() => setShowMaintConfirm(true)}
              className="iron-btn-primary min-h-10 w-full inline-flex items-center justify-center gap-2 text-xs"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{isSendingMaint ? 'Queueing notice...' : 'Send Maintenance Alert'}</span>
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showMaintConfirm}
        onClose={() => setShowMaintConfirm(false)}
        onConfirm={handleSendMaintenanceAlert}
        title="Send System Maintenance Alert"
        message="This will queue a privacy-safe Web Push notification to all active student PWA devices: 'IRON is undergoing scheduled maintenance.' No student data is exposed."
        confirmLabel="Queue Broadcast"
        cancelLabel="Cancel"
        isDestructive={false}
      />
    </div>
  );
};

