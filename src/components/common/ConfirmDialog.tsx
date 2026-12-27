import React from 'react';
import { Modal } from './Modal';
import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  isDestructive?: boolean;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  isDestructive = false,
}) => {
  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} maxWidth="max-w-md">
      <div className="flex items-start gap-4">
        {isDestructive && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        )}
        <div className="space-y-2">
          <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed whitespace-pre-line">
            {message}
          </p>
        </div>
      </div>
      <div className="flex items-center justify-end gap-3 mt-6 pt-4 border-t border-[var(--color-border)]">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium text-[var(--color-text-primary)] bg-white border border-[var(--color-border)] rounded-lg hover:bg-[var(--color-page)] transition-colors"
        >
          {cancelLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className={`px-4 py-2 text-xs font-semibold text-white rounded-lg transition-colors ${
            isDestructive
              ? 'bg-rose-700 hover:bg-rose-800'
              : 'bg-[var(--color-forest)] hover:bg-[var(--color-moss)]'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </Modal>
  );
};
