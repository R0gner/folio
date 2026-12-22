import { useCallback, useEffect, useRef, useState } from 'react';
import type { DraftGuard } from '@/hooks/useDraft';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useRefreshChanged } from '@/hooks/useQueries';

/** Several drafts behind one Save button. */
export function joinGuards(...guards: DraftGuard[]): DraftGuard {
  return {
    key: guards.map((g) => g.key).join(' '),
    conflict: guards.some((g) => g.conflict),
    takeStored: () => guards.forEach((g) => g.takeStored()),
    keepMine: () => guards.forEach((g) => g.keepMine()),
  };
}

interface GuardedSave {
  save: () => void;
  /** Looking for newer values before the save. */
  checking: boolean;
}

/**
 * Saves a draft only over the values its edits began from: looks for changes made elsewhere first and stops
 * when an edited field is among them (the mask shows `DraftConflict`). Without a guard (a new object) it
 * saves right away.
 */
export function useGuardedSave(guard: DraftGuard | undefined, submit: () => void, fileId?: string): GuardedSave {
  const { selectedFileId } = usePortfolio();
  const refresh = useRefreshChanged();
  const [checking, setChecking] = useState(false);
  const latest = useRef({ guard, submit });
  useEffect(() => {
    latest.current = { guard, submit };
  });
  const target = fileId ?? selectedFileId;
  const save = useCallback(async () => {
    const key = latest.current.guard?.key;
    if (key !== undefined) {
      setChecking(true);
      await refresh(target);
      setChecking(false);
      // Another object is open by now; the edits of this one are still in its draft.
      if (latest.current.guard?.key !== key) return;
      if (latest.current.guard.conflict) return;
    }
    latest.current.submit();
  }, [refresh, target]);
  return { save: () => void save(), checking };
}
