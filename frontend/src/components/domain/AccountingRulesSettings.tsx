import { useState } from 'react';
import { Check, Copy, Eye, Pencil, Save } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import { PageSection } from '@/components/layout/Page';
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
import { useAccountingRulesQuery, useHealthQuery, useSaveAccountingRulesMutation } from '@/hooks/useQueries';

type RulesViewMode = 'edit' | 'preview';

const isDraft = (value: unknown) => value === null || typeof value === 'string';

/** Settings tab "Rules": the accounting rules (Markdown) that guide AI agents booking via MCP. */
export function AccountingRulesSettings() {
  const { t } = useTranslation();
  const { selectedFileId } = usePortfolio();
  const [copiedRules, setCopiedRules] = useState(false);
  // An unsaved draft survives switching Settings tabs or pages (until saved or discarded).
  const draftKey = selectedFileId ? `folio.rules.draft.${selectedFileId}` : null;
  const [rulesMode, setRulesMode] = usePersistentState<RulesViewMode>(
    selectedFileId ? `folio.rules.mode.${selectedFileId}` : null,
    'preview',
    { isValid: isOneOf(['edit', 'preview']) },
  );
  const [rulesDraft, setRulesDraft] = usePersistentState<string | null>(draftKey, null, { isValid: isDraft });
  // The revision the draft started from: a save based on rules changed elsewhere since is refused (409).
  const [draftBase, setDraftBase] = usePersistentState<string | null>(
    selectedFileId ? `folio.rules.draftBase.${selectedFileId}` : null,
    null,
    { isValid: isDraft },
  );
  const [rulesSavedNotice, setRulesSavedNotice] = useState(false);
  const healthQuery = useHealthQuery();
  const rulesQuery = useAccountingRulesQuery();
  const saveRulesMutation = useSaveAccountingRulesMutation();

  const isReadOnly = IS_DEMO_MODE || Boolean(healthQuery.data?.readOnly);
  const serverRulesContent = rulesQuery.data?.content ?? rulesQuery.data?.markdown ?? '';
  const activeRulesText = rulesDraft !== null ? rulesDraft : serverRulesContent;
  const hasUnsavedRules = rulesDraft !== null && rulesDraft !== serverRulesContent;
  const isStarterTemplate =
    rulesQuery.data !== undefined && (rulesQuery.data.custom === false || rulesQuery.data.source === 'default');

  const handleCopyRules = async () => {
    if (!activeRulesText) return;
    try {
      await navigator.clipboard.writeText(activeRulesText);
      setCopiedRules(true);
      setTimeout(() => setCopiedRules(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };
  const discardDraft = () => {
    setRulesDraft(null);
    setDraftBase(null);
    saveRulesMutation.reset();
  };
  const reloadRules = () => {
    discardDraft();
    void rulesQuery.refetch();
  };
  const handleSaveRules = () => {
    if (isReadOnly || !hasUnsavedRules) return;
    setRulesSavedNotice(false);
    saveRulesMutation.mutate(
      { content: activeRulesText, scope: 'file', revision: draftBase ?? rulesQuery.data?.revision },
      {
        onSuccess: () => {
          setRulesDraft(null);
          setDraftBase(null);
          setRulesSavedNotice(true);
          setTimeout(() => setRulesSavedNotice(false), 4000);
        },
      },
    );
  };
  return (
    <PageSection>
      <CardHeader className="md:pb-3">
        <div className="flex flex-wrap items-center gap-2">
          {rulesQuery.data && (
            <Badge variant={isStarterTemplate ? 'default' : 'accent'}>
              {isStarterTemplate ? t('activity.rulesSourceDefault') : t('activity.rulesSourceCustom')}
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
          {!isReadOnly && hasUnsavedRules && (
            <Button
              variant="ghost"
              size="sm"
              disabled={saveRulesMutation.isPending}
              onClick={discardDraft}
            >
              {t('activity.discardChanges')}
            </Button>
          )}
          {!isReadOnly && (
            <Button
              variant="default"
              size="sm"
              disabled={!hasUnsavedRules}
              busy={saveRulesMutation.isPending}
              onClick={handleSaveRules}
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{saveRulesMutation.isPending ? t('activity.savingRules') : t('activity.saveRules')}</span>
            </Button>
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
          {t('activity.rulesPathHint', { fileId: selectedFileId ?? 'portfolio' })}
        </p>
        {isStarterTemplate && <Notice tone="hint">{t('activity.starterTemplateHint')}</Notice>}
        {rulesSavedNotice && <Notice tone="success">{t('activity.rulesSaved')}</Notice>}
        <MutationError mutation={saveRulesMutation} onReload={reloadRules} />

        <QueryState query={rulesQuery} loading={<Skeleton className="h-64 w-full" />} errorClassName="">
          {() =>
            !isReadOnly && rulesMode === 'edit' ? (
              <textarea
                value={activeRulesText}
                onChange={(e) => {
                  if (rulesDraft === null) setDraftBase(rulesQuery.data?.revision ?? null);
                  setRulesDraft(e.target.value);
                  if (rulesSavedNotice) setRulesSavedNotice(false);
                }}
                aria-label={t('activity.tabRules')}
                placeholder={t('activity.rulesEditorPlaceholder')}
                spellCheck={false}
                className="w-full h-[55dvh] min-h-[340px] md:h-[calc(100dvh-18.5rem)] md:min-h-[460px] rounded-lg border border-border bg-bg p-3.5 md:p-4 text-xs font-mono text-fg placeholder:text-fg-subtle leading-relaxed focus:outline-none focus-visible:ring-1 focus-visible:ring-accent resize-y"
              />
            ) : (
              <MarkdownView content={activeRulesText} />
            )
          }
        </QueryState>
      </CardContent>
    </PageSection>
  );
}
