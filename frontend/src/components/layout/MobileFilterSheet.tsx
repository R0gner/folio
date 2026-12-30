import { useState, type ReactNode } from 'react';
import { Check, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CategorySearch, CategoryTree } from '@/components/domain/CategoryFilter';
import { FileUnlockForm } from '@/components/domain/FileUnlock';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { useCategoryOptions } from '@/hooks/useCategoryOptions';
import { useHasUnsavedEdits } from '@/hooks/useUnsavedEdits';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useLockedFiles } from '@/hooks/useQueries';
import { useScopeOptions } from '@/hooks/useScopeOptions';
import { cn } from '@/lib/cn';
import type { TopBarScope } from '@/lib/routes';
import type { ScopeOption } from '@/lib/scopeOptions';

type Level = 'main' | 'file' | 'depot' | 'category' | 'unlock';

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
      {heading && <li role="presentation" className="px-5 pt-4 pb-1 text-xs font-medium text-fg-muted">{heading}</li>}
      {options.map((o) => (
        <li key={o.value} role="presentation">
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
export function MobileFilterSheet({ onOpen, scope = 'analysis' }: { onOpen?: () => void; scope?: TopBarScope }) {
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
  } = usePortfolio();
  const { groups } = useScopeOptions();
  const categories = useCategoryOptions();
  const unsaved = useHasUnsavedEdits();
  const locked = useLockedFiles();
  const [open, setOpen] = useState(false);
  const [level, setLevel] = useState<Level>('main');
  const [choice, setChoice] = useState('');
  const [draft, setDraft] = useState<string[]>([]);
  const [search, setSearch] = useState('');

  const showPortfolioFilters = scope === 'analysis';
  const showFileSwitcher = scope !== 'app' && files.length + locked.length > 1;
  if (!showPortfolioFilters && !showFileSwitcher) return null;

  const filtersActive = showPortfolioFilters && filter !== 'all';
  const allDepots: ScopeOption = { value: 'all', label: t('controls.allDepots') };
  const depotLabel = groups.flatMap((g) => g.options).find((o) => o.value === depotFilter)?.label ?? allDepots.label;
  const fileOptions = files.map((f) => ({ value: f.id, label: f.name }));
  const lockedChoice = locked.find((f) => f.id === choice);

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
    if (next === 'category') setDraft(categories.applied);
    setLevel(next);
  };
  const apply = () => {
    if (level === 'file' && lockedChoice) {
      setLevel('unlock');
      return;
    }
    // Choosing a file resets the other filters; the one already open keeps them.
    if (level === 'file' && choice && choice !== selectedFileId) setSelectedFileId(choice);
    if (level === 'depot') setDepotFilter(choice);
    if (level === 'category') setCategoryFilter(draft);
    setLevel('main');
  };

  const footerFor = (resetDisabled: boolean, onReset?: () => void): ReactNode => (
    <>
      {onReset && (
        <Button variant="secondary" onClick={onReset} disabled={resetDisabled}>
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
      body = (
        <>
          <ChoiceList options={fileOptions} value={choice} onChange={setChoice} />
          <ChoiceList
            options={locked.map((f) => ({ value: f.id, label: f.name }))}
            value={choice}
            onChange={setChoice}
            heading={t('fileUnlock.locked')}
          />
        </>
      );
      break;
    case 'unlock':
      title = lockedChoice?.name ?? '';
      body = lockedChoice && <FileUnlockForm file={lockedChoice} onOpened={() => setLevel('main')} />;
      break;
    case 'depot':
      title = t('controls.depotFilter');
      footer = footerFor(choice === 'all', () => setChoice('all'));
      body = (
        <>
          <ChoiceList options={[allDepots]} value={choice} onChange={setChoice} />
          {groups.map((g) => (
            <ChoiceList
              key={g.id}
              options={g.options}
              value={choice}
              onChange={setChoice}
              heading={t(`controls.scopeGroups.${g.id}`)}
            />
          ))}
        </>
      );
      break;
    case 'category':
      title = t('controls.categoryFilter');
      footer = footerFor(draft.length === 0, () => setDraft([]));
      body = (
        <CategoryTree tree={categories.tree} all={categories.all} draft={draft} onDraftChange={setDraft} search={search} />
      );
      break;
    default:
      footer = showPortfolioFilters ? (
        <Button
          variant="secondary"
          onClick={() => {
            setDepotFilter('all');
            setCategoryFilter([]);
          }}
          disabled={depotFilter === 'all' && categoryFilter.length === 0}
        >
          {t('controls.reset')}
        </Button>
      ) : undefined;
      body = (
        <>
          {showFileSwitcher && !unsaved && (
            <NavRow
              label={t('controls.portfolioFile')}
              value={selectedFile?.name ?? ''}
              active={false}
              onClick={() => enter('file')}
            />
          )}
          {showFileSwitcher && unsaved && (
            <li className="px-5 py-3 text-sm text-fg-muted">
              <span className="block text-base text-fg-muted">{t('controls.portfolioFile')}</span>
              <span className="block truncate text-sm">{selectedFile?.name ?? ''}</span>
              <span className="block text-xs">{t('controls.fileLockedUnsaved')}</span>
            </li>
          )}
          {showPortfolioFilters && (
            <NavRow label={t('controls.depotFilter')} value={depotLabel} active={depotFilter !== 'all'} onClick={() => enter('depot')} />
          )}
          {showPortfolioFilters && categories.tree.length > 0 && (
            <NavRow
              label={t('controls.categoryFilter')}
              value={categories.label}
              active={categories.applied.length > 0}
              onClick={() => enter('category')}
            />
          )}
        </>
      );
  }

  return (
    <BottomSheet
      open={open}
      onOpenChange={openSheet}
      onlyBelow="tablet"
      title={title}
      onBack={level === 'main' ? undefined : () => setLevel(level === 'unlock' ? 'file' : 'main')}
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
      {level === 'category' || level === 'unlock' ? (
        body
      ) : (
        <ul className="-mx-5" role={level === 'main' ? undefined : 'radiogroup'} aria-label={title}>
          {body}
        </ul>
      )}
    </BottomSheet>
  );
}
