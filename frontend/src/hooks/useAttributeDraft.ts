import { useMemo } from 'react';
import type { AttributeTypeInfo } from '@/api/types';
import { useDraft, type DraftGuard } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAttributesQuery } from '@/hooks/useQueries';
import { attributeText, attributeValue, securityAttributeTypes } from '@/lib/attributes';

export interface AttributeDraft {
  types: AttributeTypeInfo[];
  /** Attribute type id to the text of its field. */
  values: Record<string, string>;
  set: (id: string, text: string) => void;
  /** What a save sends (`attributes.set`): only edited attributes, null removes one. */
  changes: Record<string, unknown>;
  dirty: boolean;
  valid: boolean;
  reset: () => void;
  hold: () => () => void;
  guard: DraftGuard;
}

/** Unsaved edits of a security's attributes; typed numbers belong to the UI language, so each has its own draft. */
export function useAttributeDraft(uuid: string | undefined): AttributeDraft {
  const { selectedFileId, language } = usePortfolio();
  const { data } = useAttributesQuery();
  const types = useMemo(() => (uuid ? securityAttributeTypes(data?.types ?? []) : []), [uuid, data]);
  const stored = useMemo(() => {
    const values = data?.values.find((v) => v.uuid !== null && v.uuid === uuid)?.values ?? {};
    return Object.fromEntries(types.map((type) => [type.id, attributeText(type.kind, values[type.id], language)]));
  }, [types, data, uuid, language]);
  const prefix = `folio.draft.${selectedFileId}.security-attributes.${uuid ?? 'new'}.`;
  const draft = useDraft<Record<string, string>>(prefix + language, stored, { clearPrefix: prefix });
  const { changes, valid } = useMemo(() => {
    const out: Record<string, unknown> = {};
    let allValid = true;
    for (const { id, kind } of types) {
      const text = draft.changed[id];
      if (text === undefined) continue;
      const value = attributeValue(kind, text, language);
      if (value === undefined) allValid = false;
      // Another way to write the stored value (or an operator without a price) is no change.
      if (value !== attributeValue(kind, stored[id], language)) out[id] = value;
    }
    return { changes: out, valid: allValid };
  }, [types, draft.changed, stored, language]);
  return { types, values: draft.values, set: draft.set, changes, dirty: Object.keys(changes).length > 0, valid, reset: draft.reset, hold: draft.hold, guard: draft };
}
