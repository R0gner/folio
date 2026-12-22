import { ArrowDown, ArrowUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DashboardWidget, ReportingPeriod } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { useTaxonomyTreeQuery } from '@/hooks/useQueries';
import { MAX_WIDGET_TITLE, WIDTH_LABELS, resolvePeriod, type WidgetWidth } from '@/lib/dashboards';
import { widgetDefinition } from './registry';
import { ScopeFields } from './ScopeFields';
import { ScopeProvider } from './ScopeProvider';
import { selectValue, widgetTitle, type WidgetOption, type WidgetOptions } from './widget';
import { WidgetTile } from './WidgetTile';

interface TileSettingsProps {
  widget: DashboardWidget;
  onChange: (patch: Partial<DashboardWidget>) => void;
  /** Place in the dashboard, from 0. */
  index: number;
  count: number;
  onMove: (to: number) => void;
  periods: readonly ReportingPeriod[];
  /** What the dashboard itself fixes, for the preview. */
  dashboard: { period: string | null; filter: string | null };
}

/** Everything about one tile, with the tile itself on top as it will look, real figures included. */
export function TileSettings({ widget, onChange, index, count, onMove, periods, dashboard }: TileSettingsProps) {
  const { t } = useTranslation();
  const definition = widgetDefinition(widget.type);
  return (
    <div className="space-y-4">
      <div role="group" aria-label={t('dashboards.preview')}>
        {/* Only to look at: its links would leave the page. */}
        <div inert className="overflow-hidden rounded-xl border border-border md:border-0">
          <ScopeProvider period={dashboard.period ? resolvePeriod(dashboard.period, periods) : null} filter={dashboard.filter}>
            <WidgetTile widget={widget} periods={periods} fixed={Boolean(dashboard.period || dashboard.filter)} />
          </ScopeProvider>
        </div>
      </div>
      {definition && (
        <>
          {definition.options.map((option) => (
            <OptionField
              key={option.key}
              option={option}
              options={widget.options}
              onChange={(value) => {
                const others = Object.entries(widget.options).filter(([key]) => key !== option.key);
                onChange({ options: Object.fromEntries(value === null ? others : [...others, [option.key, value]]) });
              }}
            />
          ))}
          <FormField label={t('dashboards.tileTitle')}>
            {(field) => (
              <Input
                {...field}
                value={widget.title ?? ''}
                placeholder={widgetTitle({ ...widget, title: null }, definition, t)}
                maxLength={MAX_WIDGET_TITLE}
                autoComplete="off"
                onChange={(e) => onChange({ title: e.target.value || null })}
              />
            )}
          </FormField>
          <div className="space-y-1.5">
            <div className="text-xs font-medium text-fg-muted">{t('dashboards.width')}</div>
            <SegmentedControl
              ariaLabel={t('dashboards.width')}
              value={String(widget.width)}
              onValueChange={(width) => onChange({ width: Number(width) })}
              options={definition.widths.map((width: WidgetWidth) => ({ value: String(width), label: WIDTH_LABELS[width] }))}
            />
            <p className="text-xs text-fg-subtle">{t('dashboards.widthHint')}</p>
          </div>
          <ScopeFields
            period={widget.period}
            filter={widget.filter}
            periods={periods}
            followPeriod={t('dashboards.followsDashboard')}
            followFilter={t('dashboards.followsDashboard')}
            onChange={onChange}
          />
        </>
      )}
      <div className="space-y-1.5">
        <div className="text-xs font-medium text-fg-muted tabular-nums" role="status">
          {t('dashboards.position', { position: index + 1, count })}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <MoveButton end={index === 0} onMove={() => onMove(index - 1)}>
            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            {t('dashboards.moveForward')}
          </MoveButton>
          <MoveButton end={index === count - 1} onMove={() => onMove(index + 1)}>
            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            {t('dashboards.moveBack')}
          </MoveButton>
        </div>
      </div>
    </div>
  );
}

/** Stays focusable at the end of the way: a disabled button would drop the keyboard focus. */
function MoveButton({ end, onMove, children }: { end: boolean; onMove: () => void; children: React.ReactNode }) {
  return (
    <Button variant="secondary" aria-disabled={end} className="aria-disabled:opacity-50" onClick={() => !end && onMove()}>
      {children}
    </Button>
  );
}

const DEFAULT = 'default';

function OptionField({ option, options, onChange }: { option: WidgetOption; options: WidgetOptions; onChange: (value: string | null) => void }) {
  const { t } = useTranslation();
  if (option.kind === 'taxonomy') return <TaxonomyField option={option} value={options[option.key]} onChange={onChange} />;
  return (
    <FormField label={t(option.labelKey)}>
      {(field) => (
        <Select value={selectValue({ options: [option] }, options, option.key)} onValueChange={onChange}>
          <SelectTrigger {...field} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {option.choices.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {t(c.labelKey, { count: c.count })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}

function TaxonomyField({ option, value, onChange }: { option: WidgetOption; value?: string; onChange: (value: string | null) => void }) {
  const { t } = useTranslation();
  const taxonomies = useTaxonomyTreeQuery().data?.taxonomies;
  const missing = Boolean(value && taxonomies && !taxonomies.some((tax) => tax.id === value));
  return (
    <FormField label={t(option.labelKey)} error={missing ? t('dashboards.taxonomyMissing') : null}>
      {(field) => (
        <Select value={value ?? DEFAULT} onValueChange={(v) => onChange(v === DEFAULT ? null : v)}>
          <SelectTrigger {...field} className="w-full">
            <SelectValue placeholder={t('data.transactions.choose')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT}>{t('dashboards.taxonomyOfApp')}</SelectItem>
            {taxonomies?.map((tax) => (
              <SelectItem key={tax.id} value={tax.id}>
                {tax.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  );
}
