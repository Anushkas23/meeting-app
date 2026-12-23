import type { ConnectionPhase } from '@meetly/shared';

interface ConnectionStatusProps {
  phase: ConnectionPhase;
}

const phaseConfig: Record<ConnectionPhase, { label: string; dotClass: string; textClass: string }> = {
  idle: { label: 'Ready', dotClass: 'bg-slate-400', textClass: 'text-slate-300' },
  joining: { label: 'Joining...', dotClass: 'bg-[#F59E0B] animate-pulse', textClass: 'text-amber-200' },
  waiting: { label: 'Waiting', dotClass: 'bg-indigo-400', textClass: 'text-slate-200' },
  connecting: { label: 'Connecting...', dotClass: 'bg-[#F59E0B] animate-pulse', textClass: 'text-amber-200' },
  connected: { label: 'Connected', dotClass: 'bg-[#16A34A]', textClass: 'text-emerald-200' },
  reconnecting: { label: 'Reconnecting...', dotClass: 'bg-[#F59E0B] animate-pulse', textClass: 'text-amber-200' },
  failed: { label: 'Connection failed', dotClass: 'bg-[#DC2626]', textClass: 'text-red-200' },
  ended: { label: 'Ended', dotClass: 'bg-slate-500', textClass: 'text-slate-400' },
};

export function ConnectionStatus({ phase }: ConnectionStatusProps) {
  const config = phaseConfig[phase];
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#1B1E27] px-3 py-1 text-xs font-medium ${config.textClass}`}
      role="status"
      aria-live="polite"
    >
      <span className={`h-2 w-2 rounded-full ${config.dotClass}`} aria-hidden="true" />
      <span>{config.label}</span>
    </span>
  );
}
