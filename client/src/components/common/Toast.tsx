import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ToastItem } from '../../types/index.js';

interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const toneClasses: Record<ToastItem['tone'], string> = {
  info: 'bg-[#1B1E27] border-white/15 text-slate-100',
  success: 'bg-[#14291E] border-[#16A34A]/40 text-emerald-100',
  error: 'bg-[#2C1517] border-[#DC2626]/40 text-red-100',
};

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) {
    return null;
  }

  return (
    <div
      className="fixed top-4 right-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-center gap-2.5 rounded-[12px] border px-3.5 py-2.5 text-sm shadow-lg ${toneClasses[toast.tone]}`}
        >
          {toast.tone === 'success' && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#16A34A]" aria-hidden="true" />
          )}
          {toast.tone === 'error' && (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
          )}
          {toast.tone === 'info' && (
            <Info className="h-4 w-4 shrink-0 text-indigo-400" aria-hidden="true" />
          )}
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            aria-label="Dismiss notification"
            className="rounded p-0.5 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
