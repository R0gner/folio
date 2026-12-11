import { useState, type ReactNode } from 'react';
import { Check, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CategorySearch, CategoryTree } from '@/components/domain/CategoryFilter';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { useCategoryOptions } from '@/hooks/useCategoryOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useScopeOptions, type ScopeOption } from '@/hooks/useScopeOptions';
import { cn } from '@/lib/cn';

type Level = 'main' | 'file' | 'depot' | 'category' | 'currency';

function NavRow({ label, value, active, onClick }: { label: string; value: string; active: boolean; onClick: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        className="w-full flex items-center gap-3 min-h-[56px] px-5 text-left hover:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover cursor-pointer"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-base text-fg">{label}</span>
          <span className={cn('block truncate text-sm', active ? 'text-accent font-medium' : 'text-fg-muted')}>{value}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-fg-muted" />
      </button>
    </li>
  );
}

function ChoiceList({
  options,
  value,
  onChange,
  heading,
}: {
  options: ScopeOption[];
  value: string;
  onChange: (value: string) => void;
  heading?: string;
}) {
  if (options.length === 0) return null;
  return (
    <>
      {heading && <li className="px-5 pt-4 pb-1 text-xs font-medium text-fg-muted">{heading}</li>}
      {options.map((o) => (
        <li key={o.value}>
          <button
            type="button"
            role="radio"
            aria-checked={o.value === value}
            onClick={() => onChange(o.value)}
            className="w-full flex items-center justify-between gap-3 min-h-[48px] px-5 text-left text-base text-fg hover:bg-surface-hover focus:outline-none focus-visible:bg-surface-hover cursor-pointer"
          >
            <span className="truncate">{o.label}</span>
            {o.value === value && <Check className="h-4 w-4 shrink-0 text-accent" strokeWidth={3} />}
          </button>
        </li>
      ))}
    </>
  );
}

/**
 * Phone filter sheet with in-sheet navigation: the main level lists the filters with their current
 * value; each opens a level in the same sheet ("Zurück" discards, "Übernehmen" applies and goes up,
 * "Zurücksetzen" resets the draft). No nested sheets or popups.
 */
export function MobileFilterSheet({ onOpen }: { onOpen?: () => void }) {
  const { t } = useTranslation();
  const {
    files,
    selectedFileId,
    selectedFile,
    setSelectedFileId,
    filter,
    depotFilter,
    setDepotFilter,
    categoryFilter,
    setCategoryFilter,
    currency,
    setCurrency,
  } = usePortfolio();
  const { currencies, portfolios, accounts } = useScopeOptions();
  const categories = useCategoryOptions();
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<Level>('main');
  const [choice, setChoice] = useState('');
  const [draft, setDraft] = useState<string[]>([]);
  const [search, setSearch] = useState('');

  const filtersActive = filter !== 'all';
  const baseCurrency = selectedFile?.baseCurrency ?? 'EUR';
  const allDepots: ScopeOption = { value: 'all', label: t('controls.allDepots') };
  const depotLabel = [...portfolios, ...accounts].find((o) => o.value === depotFilter)?.label ?? allDepots.label;
  const fileOptions = files.map((f) => ({ value: f.id, label: f.name }));

  const openSheet = (next: boolean) => {
    if (next) {
      onOpen?.();
      setLevel('main');
    }
    setOpen(next);
  };
  const enter = (next: Level) => {
    setSearch('');
    if (next === 'file') setChoice(selectedFileId ?? '');
    if (next === 'depot') setChoice(depotFilter);
    if (next === 'currency') setChoice(currency);
    if (next === 'category') setDraft(categories.applied);
    setLevel(next);
  };
  const apply = () => {
    if (level === 'file' && choice) setSelectedFileId(choice);
    if (level === 'depot') setDepotFilter(choice);
    if (level === 'currency') setCurrency(choice);
    if (level === 'category') setCategoryFilter(draft);
    setLevel('main');
  };

  const footerFor = (resetDisabled: boolean, onReset?: () => void): ReactNode => (
    <>
      {onReset && (
        <Button variant="ghost" onClick={onReset} disabled={resetDisabled}>
          {t('controls.reset')}
        </Button>
      )}
      <Button onClick={apply}>{t('controls.apply')}</Button>
    </>
  );

  let title = t('controls.filters');
  let footer: ReactNode;
  let body: ReactNode;
  switch (level) {
    case 'file':
      title = t('controls.portfolioFile');
      footer = footerFor(true);
      body = <ChoiceList options={fileOptions} value={choice} onChange={setChoice} />;
      break;
    case 'depot':
      title = t('controls.depotFilter');
      footer = footerFor(choice === 'all', () => setChoice('all'));
      body = (
        <>
          <ChoiceList options={[allDepots]} value={choice} onChange={setChoice} />
          <ChoiceList options={portfolios} value={choice} onChange={setChoice} heading={t('nav.holdings')} />
          <ChoiceList options={accounts} value={choice} onChange={setChoice} heading={t('overview.cash')} />
        </>
      );
      break;
    case 'currency':
      title = t('controls.currency');
      footer = footerFor(choice === baseCurrency, () => setChoice(baseCurrency));
      body = <ChoiceList options={currencies.map((c) => ({ value: c, label: c }))} value={choice} onChange={setChoice} />;
      break;
    case 'category':
      title = t('controls.categoryFilter');
      footer = footerFor(draft.length === 0, () => setDraft([]));
      body = (
        <CategoryTree tree={categories.tree} all={categories.all} draft={draft} onDraftChange={setDraft} search={search} />
      );
      break;
    default:
      footer = (
        <Button
          variant="ghost"
          onClick={() => {
            setDepotFilter('all');
            setCategoryFilter([]);
          }}
          disabled={depotFilter === 'all' && categoryFilter.length === 0}
        >
          {t('controls.reset')}
        </Button>
      );
      body = (
        <>
          {files.length > 1 && (
            <NavRow
              label={t('controls.portfolioFile')}
              value={selectedFile?.name ?? ''}
              active={false}
              onClick={() => enter('file')}
            />
          )}
          <NavRow label={t('controls.depotFilter')} value={depotLabel} active={depotFilter !== 'all'} onClick={() => enter('depot')} />
          {categories.tree.length > 0 && (
            <NavRow
              label={t('controls.categoryFilter')}
              value={categories.label}
              active={categories.applied.length > 0}
              onClick={() => enter('category')}
            />
          )}
          <NavRow label={t('controls.currency')} value={currency} active={currency !== baseCurrency} onClick={() => enter('currency')} />
        </>
      );
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={openSheet}
      title={title}
      onBack={level === 'main' ? undefined : () => setLevel('main')}
      tall={level === 'category'}
      pinned={level === 'category' ? <CategorySearch value={search} onChange={setSearch} /> : undefined}
      footer={footer}
      trigger={
        <Button
          variant="ghost"
          size="icon"
          aria-label={filtersActive ? t('controls.filtersActive') : t('controls.filters')}
          className={cn('relative h-11 w-11 hover:text-fg', filtersActive ? 'text-accent' : 'text-fg-muted')}
        >
          <SlidersHorizontal className="h-4 w-4" />
          {filtersActive && <span className="absolute top-2 right-2 h-2 w-2 rounded-full bg-accent" aria-hidden="true" />}
        </Button>
      }
    >
      {level === 'category' ? (
        body
      ) : (
        <ul className="-mx-5" role={level === 'main' ? undefined : 'radiogroup'} aria-label={title}>
          {body}
        </ul>
      )}
    </BottomSheet>
  );
}
