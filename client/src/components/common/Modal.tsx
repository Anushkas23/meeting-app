import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
  tone?: 'light' | 'dark';
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  tone = 'dark',
}: ModalProps) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const surfaceClass =
    tone === 'dark'
      ? 'bg-[#1B1E27] border-white/10 text-slate-100'
      : 'bg-white border-[#E2E8F0] text-[#0F172A]';
  const descClass = tone === 'dark' ? 'text-slate-400' : 'text-[#64748B]';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="meetly-modal-title"
        className={`w-full max-w-md rounded-[16px] border p-6 shadow-2xl ${surfaceClass}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="meetly-modal-title" className="text-lg font-semibold">
              {title}
            </h2>
            {description && <p className={`mt-1.5 text-sm ${descClass}`}>{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-5">{children}</div>
      </div>
    </div>
  );
}
