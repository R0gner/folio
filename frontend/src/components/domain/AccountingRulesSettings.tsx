import { useState } from 'react';
import { Check, Copy, Eye, Pencil } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageSection } from '@/components/layout/Page';
import { MaskFooter } from '@/components/maintenance/MaskLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardContent, CardHeader } from '@/components/ui/Card';
import { MarkdownView } from '@/components/ui/MarkdownView';
import { Notice } from '@/components/ui/Notice';
import { MutationError, QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { useAccountingRulesQuery, useSaveAccountingRulesMutation, useWriteLockReason } from '@/hooks/useQueries';
import { copyText } from '@/lib/clipboard';
import { errorCode } from '@/lib/errors';

type RulesViewMode = 'edit' | 'preview';

const isDraft = (value: unknown) => value === null || typeof value === 'string';

/** Settings tab "Rules": the accounting rules (Markdown) that guide AI agents booking via MCP. */
export function AccountingRulesSettings() {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const [copiedRules, setCopiedRules] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  // An unsaved draft survives switching Settings tabs or pages (until saved or discarded).
  const draftKey = selectedFileId ? `folio.rules.draft.${selectedFileId}` : null;
  const [rulesMode, setRulesMode] = usePersistentState<RulesViewMode>(
    selectedFileId ? `folio.rules.mode.${selectedFileId}` : null,
    'preview',
    { isValid: isOneOf(['edit', 'preview']) },
  );
  const [rulesDraft, setRulesDraft] = usePersistentState<string | null>(draftKey, null, { isValid: isDraft });
  // The rules version the draft started from: a save sends it, so a newer save elsewhere is not overwritten (#317).
  const [draftBase, setDraftBase] = usePersistentState<string | null>(
    selectedFileId ? `folio.rules.base.${selectedFileId}` : null,
    null,
    { isValid: isDraft },
  );
  const [rulesSavedNotice, setRulesSavedNotice] = useState(false);
  const writeLock = useWriteLockReason();
  const rulesQuery = useAccountingRulesQuery();
  const saveRulesMutation = useSaveAccountingRulesMutation();

  const isReadOnly = Boolean(writeLock);
  const isEditing = !isReadOnly && rulesMode === 'edit';
  const conflict = errorCode(saveRulesMutation.error) === 'rules-changed';
  const serverRulesContent = rulesQuery.data?.content ?? rulesQuery.data?.markdown ?? '';
  const activeRulesText = rulesDraft !== null ? rulesDraft : serverRulesContent;
  const hasUnsavedRules = rulesDraft !== null && rulesDraft !== serverRulesContent;
  // The server refuses empty rules.
  const isBlank = hasUnsavedRules && !activeRulesText.trim();
  const isStarterTemplate =
    rulesQuery.data !== undefined && (rulesQuery.data.custom === false || rulesQuery.data.source === 'default');

  const isGlobal = rulesQuery.data?.source === 'global';

  const handleCopyRules = async () => {
    if (!activeRulesText) return;
    const ok = await copyText(activeRulesText);
    setCopyFailed(!ok);
    if (!ok) return;
    setCopiedRules(true);
    setTimeout(() => setCopiedRules(false), 2000);
  };
  const editDraft = (text: string) => {
    if (rulesDraft === null) setDraftBase(rulesQuery.data?.version ?? null);
    setRulesDraft(text);
  };
  const discardDraft = () => {
    setRulesDraft(null);
    setDraftBase(null);
    saveRulesMutation.reset();
  };
  /** `force`: overwrite rules saved elsewhere meanwhile (last write wins). */
  const handleSaveRules = (force = false) => {
    if (isReadOnly || !hasUnsavedRules || isBlank) return;
    setRulesSavedNotice(false);
    saveRulesMutation.mutate(
      { content: activeRulesText, scope: 'file', expectedVersion: force ? undefined : (draftBase ?? rulesQuery.data?.version) },
      {
        onSuccess: () => {
          setRulesDraft(null);
          setDraftBase(null);
          setRulesSavedNotice(true);
          setTimeout(() => setRulesSavedNotice(false), 4000);
        },
        // Badge and hints then describe the rules saved elsewhere; the draft and its base version stay.
        onError: (error) => {
          if (errorCode(error) === 'rules-changed') void rulesQuery.refetch();
        },
      },
    );
  };
  return (
    // The bar sticks to the viewport bottom, not inside a clipping card.
    <PageSection className="overflow-visible">
      <CardHeader className="md:pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {rulesQuery.data && (
            <Badge variant={isStarterTemplate ? 'default' : 'accent'}>
              {t(isStarterTemplate ? 'activity.rulesSourceDefault' : isGlobal ? 'activity.rulesSourceGlobal' : 'activity.rulesSourceCustom')}
            </Badge>
          )}
          {hasUnsavedRules && <Badge variant="default">{t('activity.unsavedChanges')}</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isReadOnly && (
            <SegmentedControl
              value={rulesMode}
              onValueChange={setRulesMode}
              ariaLabel={t('activity.tabRules')}
              size="sm"
              options={[
                { value: 'preview', label: t('activity.previewMode'), icon: Eye },
                { value: 'edit', label: t('activity.editMode'), icon: Pencil },
              ]}
            />
          )}
          <Button
            variant="secondary"
            size="sm"
            disabled={!activeRulesText}
            onClick={() => void handleCopyRules()}
          >
            {copiedRules ? (
              <Check className="h-3.5 w-3.5 text-positive" aria-hidden="true" />
            ) : (
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{copiedRules ? t('activity.copied') : t('activity.copyRules')}</span>
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-fg-muted">
          {t(isGlobal ? 'activity.rulesPathGlobal' : 'activity.rulesPathHint', { fileId: selectedFileId ?? 'portfolio' })}
        </p>
        {copyFailed && (
          <Notice tone="warning" onDismiss={() => setCopyFailed(false)}>
            {t('activity.copyFailed')}
          </Notice>
        )}
        {writeLock && <Notice tone="warning">{writeLock}</Notice>}
        {isStarterTemplate && !isReadOnly && <Notice tone="hint">{t('activity.starterTemplateHint')}</Notice>}
        <QueryState query={rulesQuery} loading={<Skeleton className="h-64 w-full" />} errorClassName="">
          {() =>
            isEditing ? (
              <textarea
                value={activeRulesText}
                onChange={(e) => {
                  editDraft(e.target.value);
                  if (rulesSavedNotice) setRulesSavedNotice(false);
                }}
                aria-label={t('activity.tabRules')}
                placeholder={t('activity.rulesEditorPlaceholder')}
                spellCheck={false}
                className="w-full h-[55dvh] min-h-[340px] md:h-[calc(100dvh-22.5rem)] md:min-h-[400px] rounded-lg border border-border bg-bg p-3.5 md:p-4 text-xs font-mono text-fg placeholder:text-fg-subtle leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-accent resize-y"
              />
            ) : (
              <MarkdownView content={activeRulesText} />
            )
          }
        </QueryState>
        {/* Above the bar, in view however long the rules are (like the messages of `EditorPane`). */}
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 space-y-2 rounded-xl bg-surface empty:hidden">
          {rulesSavedNotice && <Notice tone="success">{t('activity.rulesSaved')}</Notice>}
          {conflict ? (
            <Notice
              tone="warning"
              actions={
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      discardDraft();
                      void rulesQuery.refetch();
                    }}
                  >
                    {t('activity.rulesReload')}
                  </Button>
                  <Button variant="ghost" size="sm" busy={saveRulesMutation.isPending} onClick={() => handleSaveRules(true)}>
                    {t('activity.rulesSaveAnyway')}
                  </Button>
                </>
              }
            >
              {t('activity.rulesChanged')}
            </Notice>
          ) : (
            <MutationError mutation={saveRulesMutation} />
          )}
        </div>
      </CardContent>
      {!isReadOnly && (isEditing || hasUnsavedRules) && (
        <MaskFooter note={isBlank ? t('errors.rules-empty') : undefined}>
          {hasUnsavedRules && (
            <Button variant="secondary" disabled={saveRulesMutation.isPending} onClick={discardDraft}>
              {t('data.discard')}
            </Button>
          )}
          <Button disabled={!hasUnsavedRules || isBlank} busy={saveRulesMutation.isPending} onClick={() => handleSaveRules()}>
            {t('data.save')}
          </Button>
        </MaskFooter>
      )}
    </PageSection>
  );
}
