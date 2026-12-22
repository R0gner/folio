import { useState } from 'react';
import { ChevronDown, Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { OptionList, OptionRow } from '@/components/ui/OptionList';

interface GroupByPickerProps {
  /** Id of the chosen classification; `null` is no grouping. */
  value: string | null;
  onChange: (value: string | null) => void;
  options: readonly { id: string; name: string }[];
}

/** "Group" pill: divides a list by the categories of a classification. */
export function GroupByPicker({ value, onChange, options }: GroupByPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const active = options.find((o) => o.id === value);
  const choose = (id: string | null) => {
    onChange(id);
    setOpen(false);
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={setOpen}
      title={t('groupBy.title')}
      trigger={
        <Button variant={active ? 'pillActive' : 'secondary'} size="pill" className="min-w-0 rounded-full">
          <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate max-w-56">{active ? t('groupBy.by', { name: active.name }) : t('groupBy.off')}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Button>
      }
    >
      <OptionList label={t('groupBy.title')}>
        <OptionRow selected={!active} onSelect={() => choose(null)}>
          {t('groupBy.none')}
        </OptionRow>
        {options.map((option) => (
          <OptionRow key={option.id} selected={option.id === active?.id} onSelect={() => choose(option.id)}>
            <span className="min-w-0 truncate">{option.name}</span>
          </OptionRow>
        ))}
      </OptionList>
    </BottomSheet>
  );
}
