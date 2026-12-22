import { useEffect, useState } from 'react';
import { Check, Copy, Download, Share2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { Switch } from '@/components/ui/Switch';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { todayIsoDate } from '@/lib/dates';
import { displayLocale } from '@/lib/format';
import { hasAmounts, type ShareModel } from '@/lib/shareImage/model';
import { renderShareImage } from './renderShareImage';

interface ShareImageSheetProps {
  model: ShareModel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface Rendered {
  /** What it was made of: an image of other settings must never be shared. */
  source: { model: ShareModel; amounts: boolean };
  file: File;
  url: string;
}

const fileName = (title: string) =>
  `${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'folio'}-${todayIsoDate()}.png`;

/**
 * Preview of a view as an image, to share (touch devices), copy (desktop) or save. Amounts are left out until the
 * user turns them on, every time anew and whatever the app shows: an image once sent cannot be taken back.
 * Mount it with a new `key` for each opening. Browsers allow sharing and copying only over HTTPS.
 */
export function ShareImageSheet({ model, open, onOpenChange }: ShareImageSheetProps) {
  const { t } = useTranslation();
  const { language, theme } = usePortfolio();
  const touch = useMediaQuery('(pointer: coarse)');
  const [amounts, setAmounts] = useState(false);
  const [image, setImage] = useState<Rendered | null>(null);
  const [error, setError] = useState<'render' | 'send' | null>(null);
  const [copied, setCopied] = useState(false);

  // Made ahead of the tap: Safari only shares and copies what is ready when the finger lifts.
  useEffect(() => {
    let stale = false;
    renderShareImage(model, displayLocale(language, !amounts), theme).then(
      (blob) => {
        if (stale) return;
        const file = new File([blob], fileName(model.title), { type: 'image/png' });
        setImage({ source: { model, amounts }, file, url: URL.createObjectURL(blob) });
        setError(null);
        setCopied(false);
      },
      () => !stale && setError('render'),
    );
    return () => {
      stale = true;
    };
  }, [model, language, theme, amounts]);
  useEffect(() => () => void (image && URL.revokeObjectURL(image.url)), [image]);

  const ready = image && image.source.model === model && image.source.amounts === amounts ? image : null;
  const canShare = touch && Boolean(image && navigator.canShare?.({ files: [image.file] }));
  const canCopy = !canShare && typeof ClipboardItem !== 'undefined' && Boolean(navigator.clipboard?.write);

  const share = () => {
    if (!ready) return;
    navigator.share({ files: [ready.file] }).then(
      () => onOpenChange(false),
      // Closing the system's dialog is no error.
      (e: unknown) => !(e instanceof DOMException && e.name === 'AbortError') && setError('send'),
    );
  };
  const copy = () => {
    if (!ready) return;
    navigator.clipboard.write([new ClipboardItem({ 'image/png': ready.file })]).then(
      () => {
        setError(null);
        setCopied(true);
      },
      () => setError('send'),
    );
  };
  const save = () => {
    if (!ready) return;
    const link = document.createElement('a');
    link.href = ready.url;
    link.download = ready.file.name;
    link.click();
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('share.title')}
      pinned={hasAmounts(model) && <Switch checked={amounts} onCheckedChange={setAmounts} label={t('share.showAmounts')} className="w-full justify-between text-sm" />}
      footer={
        <>
          <Button variant={canShare || canCopy ? 'secondary' : 'default'} onClick={save} disabled={!image}>
            <Download className="h-4 w-4" aria-hidden="true" />
            {t('share.save')}
          </Button>
          {canShare && (
            <Button onClick={share} disabled={!image}>
              <Share2 className="h-4 w-4" aria-hidden="true" />
              {t('share.share')}
            </Button>
          )}
          {canCopy && (
            <Button onClick={copy} disabled={!image}>
              {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {t(copied ? 'share.copied' : 'common.copy')}
            </Button>
          )}
        </>
      }
    >
      {error === 'send' && (
        <p role="alert" className="mb-3 text-sm text-negative">
          {t('share.sendFailed')}
        </p>
      )}
      {error === 'render' ? (
        <EmptyState title={t('share.renderFailed')} />
      ) : image ? (
        // Focusable, as a long image scrolls and has nothing to tab to inside.
        <figure tabIndex={0} aria-label={t('share.preview')} className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <img src={image.url} alt={model.title} className="block w-full rounded-xl border border-border" />
        </figure>
      ) : (
        <Skeleton className="aspect-[3/4] w-full" />
      )}
    </BottomSheet>
  );
}
