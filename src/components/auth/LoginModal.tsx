import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { User, Drive } from '../../types';
import {
  ShieldCheck,
  UserCheck,
  Briefcase,
  Lock,
  User as UserIcon,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../../services/api';
import { TickIcon } from '../common/MotionPrimitives';

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoginSuccess: (user: User) => void;
  drives?: Drive[];
  sessionNotice?: string | null;
  onClearNotice?: () => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  onLoginSuccess,
  sessionNotice,
  onClearNotice,
}) => {
  const [selectedRole, setSelectedRole] = useState<'TPO' | 'COORDINATOR' | 'HR'>('TPO');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [loginSucceeded, setLoginSucceeded] = useState(false);

  const handleRoleSelect = (role: 'TPO' | 'COORDINATOR' | 'HR') => {
    setSelectedRole(role);
    setError(null);
    setLoginSucceeded(false);
    if (onClearNotice) onClearNotice();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    const cleanUser = username.trim();
    const cleanPass = password.trim();

    try {
      const result = await api.auth.login(cleanUser, cleanPass);
      setLoginSucceeded(true);
      await new Promise((resolve) => setTimeout(resolve, 360));
      onLoginSuccess(result.user);
      setUsername('');
      setPassword('');
      setLoginSucceeded(false);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Invalid username or password.');
      setShakeKey((k) => k + 1);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Staff & Recruiter Authentication"
      subtitle="Sign in to access your authorized workspace"
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Role Toggle Selector */}
        <div
          role="group"
          aria-label="Select account role"
          className="grid grid-cols-3 gap-1 bg-[var(--color-page)] border border-[var(--color-border)] p-1 rounded-lg"
        >
          <button
            type="button"
            onClick={() => handleRoleSelect('TPO')}
            className={`py-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
              selectedRole === 'TPO'
                ? 'bg-[var(--color-forest)] text-white shadow-xs'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-forest)]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>TPO Admin</span>
          </button>
          <button
            type="button"
            onClick={() => handleRoleSelect('COORDINATOR')}
            className={`py-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
              selectedRole === 'COORDINATOR'
                ? 'bg-[var(--color-forest)] text-white shadow-xs'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-forest)]'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            <span>Coordinator</span>
          </button>
          <button
            type="button"
            onClick={() => handleRoleSelect('HR')}
            className={`py-2 text-xs font-medium rounded-md transition-colors flex items-center justify-center gap-1.5 ${
              selectedRole === 'HR'
                ? 'bg-[var(--color-forest)] text-white shadow-xs'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-forest)]'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>Company HR</span>
          </button>
        </div>

        {sessionNotice && (
          <div className="p-3 text-xs bg-[#FBF6E6] border border-[#E2D5B3] text-[#5C441B] rounded-lg flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#9A783F] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-[#4A3512]">Session Notice</p>
              <p className="mt-0.5 leading-relaxed">{sessionNotice}</p>
            </div>
          </div>
        )}

        {error && (
          <div
            key={`err-${shakeKey}`}
            className="iron-shake p-3 text-xs bg-rose-50 border border-rose-200 text-rose-900 rounded-lg flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-medium">{error}</p>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-[var(--color-text-primary)] mb-1">
            Username
          </label>
          <div className="relative">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-[var(--color-text-secondary)]">
              <UserIcon className="w-4 h-4" />
            </span>
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Enter username"
              className="iron-input w-full pl-9 pr-3 py-2 text-xs font-mono"
            />
          </div>
        </div>

        <div key={`pw-${shakeKey}`} className={error && shakeKey > 0 ? 'iron-shake' : ''}>
          <label className="block text-xs font-medium text-[var(--color-text-primary)] mb-1">
            Password
          </label>
          <div className="relative">
            <span className="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-[var(--color-text-secondary)]">
              <Lock className="w-4 h-4" />
            </span>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter password"
              className={`iron-input w-full pl-9 pr-3 py-2 text-xs font-mono ${
                error ? 'border-rose-400 focus:border-rose-500' : ''
              }`}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isLoading || loginSucceeded}
          className={`iron-btn-primary w-full mt-2 py-2.5 px-4 text-xs flex items-center justify-center gap-2 ${
            loginSucceeded ? '!bg-emerald-700' : ''
          }`}
        >
          {loginSucceeded ? (
            <>
              <TickIcon className="w-4 h-4 text-white" />
              <span>Signed In</span>
            </>
          ) : isLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Verifying credentials...</span>
            </>
          ) : (
            <span>
              Sign In as{' '}
              {selectedRole === 'TPO'
                ? 'TPO Admin'
                : selectedRole === 'COORDINATOR'
                ? 'Coordinator'
                : 'Company HR'}
            </span>
          )}
        </button>
      </form>
    </Modal>
  );
};
