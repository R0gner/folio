import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { dataSecurityPath, newSecurityPath, readNewSecurityParams, type NewSecurityParams } from '@/lib/routes';
import type { SecurityPrefill } from '@/lib/securitySearch';
import { overlayHistory } from './useOverlayEntry';
import { useWatchlistMutation } from './useQueries';

/**
 * "New security" as a round trip. A page opens it with `useOpenNewSecurity`, optionally asking for the
 * security back (`returnTo`); `useNewSecurity` leads through the steps and is the only place that decides
 * where a finished one goes; the asking page reads it with `usePickedSecurity`.
 *
 * History: each step is an entry, so Back goes step by step. Finishing goes back to before the first step
 * (or replaces it with the security's page), so Back never leads into a finished search.
 */
interface StepState {
  newSecurity?: {
    /** Opened by a page of the app, which is the history entry before the first step (not for a link). */
    opened?: boolean;
    /** History position of the first step; the first step itself does not carry it. */
    first?: number;
  };
}

/** `returnTo` of the import dialog: it lies over any page, and the page below must not take its security. */
export const IMPORT_RETURN = '/#import';

/** On its way to who asked (`returnTo`), who mounts when the history entry before the first step opens. */
let handedBack: { uuid: string; returnTo: string } | null = null;

/** Opens the online search from another page. */
export function useOpenNewSecurity(): (params?: NewSecurityParams) => void {
  const navigate = useNavigate();
  return useCallback(
    (params) => {
      const state: StepState = { newSecurity: { opened: true } };
      navigate(newSecurityPath('search', params), { state });
    },
    [navigate],
  );
}

/** The security the user created or picked for the asker with this `returnTo`, right after coming back; else null. */
export function usePickedSecurity(returnTo: string): string | null {
  const [picked] = useState(() => (handedBack?.returnTo === returnTo ? handedBack.uuid : null));
  useEffect(() => {
    if (picked) handedBack = null;
  }, [picked]);
  return picked;
}

export interface NewSecurity {
  params: NewSecurityParams;
  /** Changes the current step's parameters in place. */
  setParams: (change: NewSecurityParams) => void;
  choose: (key: string) => void;
  createByHand: (prefill: SecurityPrefill) => void;
  /** A security that is in the file already: goes where a new one would go, or just opens. */
  takeExisting: (uuid: string) => void;
  /** Puts an existing security on the watchlist the search was opened from. */
  addition: ReturnType<typeof useWatchlistMutation>;
  finish: (uuid: string) => void;
  cancel: () => void;
  /** Finished or cancelled and going back through the steps: they show nothing on the way. */
  leaving: boolean;
}

export function useNewSecurity(): NewSecurity {
  const navigate = useNavigate();
  const location = useLocation();
  const [query] = useSearchParams();
  const params = useMemo(() => readNewSecurityParams(query), [query]);
  const addition = useWatchlistMutation();
  const [target, setTarget] = useState<{ to: string; at: number } | null>(null);

  const { opened = false, first = overlayHistory.pageIndex() } = (location.state as StepState | null)?.newSecurity ?? {};
  const stepState: StepState = { newSecurity: { opened, first } };

  useEffect(() => {
    if (!target || overlayHistory.pageIndex() > target.at) return;
    setTarget(null);
    navigate(target.to, { replace: true });
    window.scrollTo({ top: 0, behavior: 'instant' });
  }, [target, navigate, location.key]);

  const stepsDone = () => overlayHistory.pageIndex() - first;
  /** Back to the page that opened the search. */
  const goBack = () => navigate(-(stepsDone() + 1));
  /** Puts a page in the place of all steps. */
  const replaceSteps = (to: string) => {
    setTarget({ to, at: first });
    if (stepsDone() > 0) navigate(-stepsDone());
  };
  const finish = (uuid: string) => {
    if (params.returnTo) handedBack = { uuid, returnTo: params.returnTo };
    if (params.returnTo && opened) goBack();
    else replaceSteps(params.returnTo ?? dataSecurityPath(uuid));
  };

  return {
    params,
    setParams: (change) =>
      navigate(
        { pathname: location.pathname, search: newSecurityPath('search', { ...params, ...change }).split('?')[1] ?? '' },
        { replace: true, state: location.state },
      ),
    choose: (key) => navigate(newSecurityPath({ key }, params), { state: stepState }),
    createByHand: ({ name, isin, wkn, ticker }) =>
      navigate(newSecurityPath('manual', { ...params, q: name, isin, wkn, ticker }), { state: stepState }),
    takeExisting: (uuid) => {
      if (addition.isPending) return;
      if (params.watchlist) {
        addition.mutate([{ op: 'watchlist.update', input: { name: params.watchlist, add: [uuid] } }], {
          onSuccess: () => finish(uuid),
        });
      } else if (params.returnTo) finish(uuid);
      else navigate(dataSecurityPath(uuid));
    },
    addition,
    finish,
    cancel: () => {
      if (opened) goBack();
      else replaceSteps(params.returnTo ?? dataSecurityPath());
    },
    leaving: target !== null,
  };
}
