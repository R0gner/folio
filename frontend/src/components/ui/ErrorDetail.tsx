import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { copyText } from '@/lib/clipboard';
import { cn } from '@/lib/cn';

interface ErrorDetailProps {
  /** Raw error text (provider answer, stack trace, HTML dump); shown as is. */
  text: string;
  /** Max height before the box scrolls (Tailwind class). */
  maxHeightClassName?: string;
  className?: string;
}

/**
 * Long technical error text: monospace, wraps (never scrolls sideways), fixed max height with its own
 * scroll, and a copy button. For the full text behind a short message, e.g. in a notice's sheet.
 */
export function ErrorDetail({ text, maxHeightClassName = 'max-h-48', className }: ErrorDetailProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <div className={cn('relative rounded-lg border border-border bg-surface-subtle', className)}>
      <pre
        className={cn(
          'overflow-y-auto overscroll-contain whitespace-pre-wrap wrap-anywhere p-3 pr-11 font-mono text-[11px] leading-relaxed text-fg-muted select-text',
          maxHeightClassName,
        )}
      >
        {text}
      </pre>
      <button
        type="button"
        aria-label={t('common.copy')}
        title={t('common.copy')}
        onClick={() => {
          void copyText(text).then((ok) => {
            if (!ok) return;
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="absolute right-1.5 top-1.5 inline-flex h-8 w-8 tap:h-11 tap:w-11 items-center justify-center rounded-md bg-surface/80 text-fg-muted hover:text-fg hover:bg-surface-hover cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
      >
        {copied ? <Check className="h-3.5 w-3.5 text-positive" /> : <Copy className="h-3.5 w-3.5" />}
      </button>
    </div>
  );
}
