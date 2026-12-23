import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../../utils/format.js';
import { Button } from '../common/Button.js';

interface InviteLinkProps {
  url: string;
  variant?: 'inline' | 'compact' | 'dark-inline';
  label?: string;
}

export function InviteLink({ url, variant = 'inline', label = 'Copy invite link' }: InviteLinkProps) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async () => {
    const ok = await copyToClipboard(url);
    if (!ok) {
      return;
    }
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, 2000);
  };

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={copied ? 'Invite link copied' : label}
        title={copied ? 'Copied' : label}
        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-white/10 bg-[#1B1E27] px-3 text-xs font-medium text-slate-200 hover:bg-[#262A36] transition-colors cursor-pointer"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
            <span className="hidden sm:inline text-emerald-300">Copied</span>
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5 text-slate-300" aria-hidden="true" />
            <span className="hidden sm:inline">Invite</span>
          </>
        )}
      </button>
    );
  }

  if (variant === 'dark-inline') {
    return (
      <div className="flex w-full max-w-md items-center gap-2 rounded-[12px] border border-white/10 bg-[#1B1E27] p-1.5 pl-3.5">
        <span className="min-w-0 flex-1 truncate text-sm text-slate-300 select-all">{url}</span>
        <Button
          variant="primary"
          size="sm"
          onClick={() => void handleCopy()}
          className="shrink-0"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copy link
            </>
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex w-full items-center gap-2 rounded-[12px] border border-[#E2E8F0] bg-[#F8FAFC] p-1.5 pl-3">
      <span className="min-w-0 flex-1 truncate text-xs text-[#64748B] select-all">{url}</span>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => void handleCopy()}
        className="shrink-0 h-8 px-3 text-xs"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-[#16A34A]" aria-hidden="true" />
            Copied
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </>
        )}
      </Button>
    </div>
  );
}
