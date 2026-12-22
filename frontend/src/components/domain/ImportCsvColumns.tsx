import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CsvColumn, CsvLayout, CsvMapping } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Disclosure } from '@/components/ui/Disclosure';
import { FormField, type FieldControlProps } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Notice } from '@/components/ui/Notice';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Switch } from '@/components/ui/Switch';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDeleteCsvTemplateMutation } from '@/hooks/useQueries';
import {
  bookingTypes,
  CSV_DELIMITERS,
  CSV_KINDS,
  CSV_NUMBER_FORMATS,
  isAmount,
  isDateOpen,
  withField,
  withFileFormat,
  withFormat,
  withType,
} from '@/lib/csvMapping';
import { areAmountsHidden } from '@/lib/format';

/** Radix refuses an empty value for an option. */
const NONE = '-';
const SECURITY_FIELDS = ['isin', 'wkn', 'ticker', 'name'];
const HEADER_LINES = 30;

/** Whether, and under which name, the columns are remembered for the next file. */
export interface CsvRemember {
  on: boolean;
  name: string;
}

interface ImportCsvColumnsProps {
  layout: CsvLayout;
  mapping: CsvMapping | null;
  onChange: (mapping: CsvMapping) => void;
  /** `null`: nothing to remember. */
  remember: CsvRemember | null;
  onRemember: (remember: CsvRemember) => void;
  /** The saved template in use, which can be deleted here. */
  template: string | null;
  onTemplateDeleted: () => void;
  disabled: boolean;
}

/**
 * What the columns of a CSV file are. Open when Folio is not sure, else folded. A row per column instead of a
 * table, so it works on a phone with a file of any width.
 */
export function ImportCsvColumns({ layout, mapping, onChange, remember, onRemember, template, onTemplateDeleted, disabled }: ImportCsvColumnsProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const [deleting, setDeleting] = useState(false);
  const deletion = useDeleteCsvTemplateMutation();
  const fieldName = (code: string) => t(`import.csvFields.${code}`, { defaultValue: code });
  // How a date pattern is written in the user's language: DD.MM.YYYY, TT.MM.JJJJ.
  const [day, month, year] = t('import.columns.dateLetters');
  const used = new Set(layout.columns.map((c) => c.field));
  const typeless = !used.has('type') && SECURITY_FIELDS.some((code) => used.has(code));
  const types = bookingTypes(layout.kind);
  const columnName = (c: CsvColumn) => c.name || t('import.columns.unnamed', { number: c.index + 1 });
  /** Only a column that can hold an amount hides its values, so the others can still be told apart. */
  const samples = (c: CsvColumn) =>
    c.samples.map((s) => (areAmountsHidden(locale) && c.field !== 'date' && /^[^\p{L}]*\d[^\p{L}]*(\p{L}{3})?$/u.test(s) ? '•••' : s)).join(' · ');

  return (
    <Disclosure
      label={layout.template ? t('import.columns.titleTemplate', { name: layout.template }) : t('import.columns.title')}
      defaultOpen={!layout.complete || mapping !== null}
    >
      <div className="space-y-4 rounded-lg border border-border p-3">
        {!layout.complete && (
          <Notice tone="warning">
            {layout.missing.length > 0
              ? t('import.columns.missing', { fields: layout.missing.map(fieldName).join(', ') })
              : typeless
                ? t('import.columns.typeless')
                : t('import.columns.check')}
          </Notice>
        )}
        <ul className="divide-y divide-border" aria-label={t('import.columns.title')}>
          {layout.columns.map((c) => (
            <li key={c.index} className="grid grid-cols-1 gap-2 py-2.5 first:pt-0 last:pb-0 sm:grid-cols-2 sm:gap-3">
              <div className="min-w-0 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="min-w-0 break-words font-medium text-fg">{columnName(c)}</span>
                  {c.guessed && <Badge variant="warning">{t('import.columns.guessed')}</Badge>}
                </div>
                <div className="line-clamp-2 break-words text-fg-muted">{samples(c) || t('import.columns.empty')}</div>
              </div>
              <div className="min-w-0 space-y-2">
                <Choice
                  label={columnName(c)}
                  value={c.field ?? NONE}
                  disabled={disabled}
                  options={[[NONE, t('import.columns.ignore')], ...layout.fields.map((f) => [f.code, fieldName(f.code)] as const)]}
                  onChange={(code) => onChange(withField(layout, mapping, c, code === NONE ? null : code))}
                />
                {c.formats.length > 1 && (
                  <FormField
                    label={t('import.columns.dateFormat')}
                    error={isDateOpen(c) ? t('import.columns.dateOpen', { value: c.samples[0] }) : undefined}
                  >
                    {(field) => (
                      <Choice
                        field={field}
                        value={isDateOpen(c) ? '' : (c.format ?? '')}
                        placeholder={t('import.columns.choose')}
                        disabled={disabled}
                        options={c.formats.map((f) => [f, f.replace(/d/g, day).replace(/M/g, month).replace(/y/g, year)])}
                        onChange={(format) => onChange(withFormat(layout, mapping, format, (other) => other.index === c.index))}
                      />
                    )}
                  </FormField>
                )}
              </div>
            </li>
          ))}
        </ul>

        {layout.types.length > 0 && (
          <section aria-labelledby="csv-types" className="border-t border-border pt-3">
            <h3 id="csv-types" className="mb-1 text-xs font-semibold text-fg">
              {t('import.columns.types')}
            </h3>
            <ul className="divide-y divide-border">
              {layout.types.map(({ value, count, type, guessed }) => (
                <li key={value} className="grid grid-cols-1 gap-2 py-2.5 sm:grid-cols-2 sm:gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                    <span className="min-w-0 break-words font-medium text-fg">{value}</span>
                    <span className="text-fg-muted tabular-nums">{t('import.columns.rows', { count })}</span>
                    {guessed && <Badge variant="warning">{t(type ? 'import.columns.guessed' : 'import.columns.unknown')}</Badge>}
                  </div>
                  <Choice
                    label={value}
                    // Not chosen yet, so that leaving the rows out can be chosen, too.
                    value={type ?? (guessed ? '' : NONE)}
                    placeholder={t('import.columns.leaveOut')}
                    disabled={disabled}
                    options={[[NONE, t('import.columns.leaveOut')], ...types.map((code) => [code, t(`transactions.types.${code}`)] as const)]}
                    onChange={(code) => onChange(withType(layout, mapping, value, code === NONE ? null : code))}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        <Disclosure label={t('import.columns.fileFormat')}>
          <FileFormat layout={layout} mapping={mapping} onChange={onChange} disabled={disabled} />
        </Disclosure>

        {remember && (
          <div className="space-y-2 border-t border-border pt-3">
            <Switch
              checked={remember.on}
              onCheckedChange={(on) => onRemember({ ...remember, on })}
              label={t('import.columns.remember')}
              className="w-full justify-between text-left"
            />
            {remember.on && (
              <FormField label={t('import.columns.templateName')} hint={t('import.columns.rememberHint')}>
                {(field) => (
                  <Input {...field} maxLength={80} value={remember.name} onChange={(e) => onRemember({ ...remember, name: e.target.value })} />
                )}
              </FormField>
            )}
          </div>
        )}
        {template && (
          <div className="border-t border-border pt-3">
            <Button type="button" variant="danger" size="sm" disabled={disabled} onClick={() => setDeleting(true)}>
              {t('import.columns.deleteTemplate')}
            </Button>
            <ConfirmDialog
              open={deleting}
              onOpenChange={setDeleting}
              title={t('import.columns.deleteTitle', { name: template })}
              description={t('import.columns.deleteHint')}
              confirmLabel={t('import.columns.deleteTemplate')}
              tone="danger"
              busy={deletion.isPending}
              error={deletion.error}
              onConfirm={() =>
                deletion.mutate(template, {
                  onSuccess: () => {
                    setDeleting(false);
                    onTemplateDeleted();
                  },
                })
              }
            />
          </div>
        )}
      </div>
    </Disclosure>
  );
}

function FileFormat({ layout, mapping, onChange, disabled }: Pick<ImportCsvColumnsProps, 'layout' | 'mapping' | 'onChange' | 'disabled'>) {
  const { t } = useTranslation();
  const numberFormats = new Set(layout.columns.filter(isAmount).map((c) => c.format));
  const lines = Array.from({ length: Math.max(HEADER_LINES, layout.skipLines + 1) }, (_, i) => [String(i), String(i + 1)] as const);
  return (
    <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2">
      <FormField label={t('import.columns.kind')}>
        {(field) => (
          <Choice
            field={field}
            value={layout.kind}
            disabled={disabled}
            options={CSV_KINDS.map((kind) => [kind, t(`import.csvTypes.${kind}`)])}
            onChange={(kind) => onChange(withFileFormat(layout, mapping, { kind: kind as CsvMapping['kind'] }))}
          />
        )}
      </FormField>
      <FormField label={t('import.columns.delimiter')}>
        {(field) => (
          <Choice
            field={field}
            value={layout.delimiter}
            disabled={disabled}
            options={CSV_DELIMITERS.map((d, i) => [d, t(`import.columns.delimiters.${i}`)])}
            onChange={(delimiter) => onChange(withFileFormat(layout, mapping, { delimiter }))}
          />
        )}
      </FormField>
      {numberFormats.size > 0 && (
        <FormField label={t('import.columns.numbers')}>
          {(field) => (
            <Choice
              field={field}
              value={numberFormats.size === 1 ? ([...numberFormats][0] ?? '') : ''}
              placeholder={t('import.columns.numbersMixed')}
              disabled={disabled}
              options={CSV_NUMBER_FORMATS.map((f) => [f, f.replace('0.000', '1.234').replace('0,000', '1,234').replace(/00$/, '56')])}
              onChange={(format) => onChange(withFormat(layout, mapping, format, isAmount))}
            />
          )}
        </FormField>
      )}
      <FormField label={t(layout.header ? 'import.columns.headerLine' : 'import.columns.firstLine')}>
        {(field) => (
          <Choice
            field={field}
            value={String(layout.skipLines)}
            disabled={disabled}
            options={lines}
            onChange={(skip) => onChange(withFileFormat(layout, mapping, { skipLines: Number(skip) }))}
          />
        )}
      </FormField>
      <Switch
        checked={layout.header}
        onCheckedChange={(header) => onChange(withFileFormat(layout, mapping, { header }))}
        label={t('import.columns.header')}
        disabled={disabled}
        className="justify-between text-left sm:col-span-2"
      />
    </div>
  );
}

interface ChoiceProps {
  value: string;
  options: readonly (readonly [value: string, label: string])[];
  onChange: (value: string) => void;
  disabled: boolean;
  placeholder?: string;
  /** Name for screen readers where there is no `field` with a label. */
  label?: string;
  field?: FieldControlProps;
}

function Choice({ value, options, onChange, disabled, placeholder, label, field }: ChoiceProps) {
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger {...field} aria-label={label} className="w-full">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map(([code, text]) => (
          <SelectItem key={code} value={code}>
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
