import { useSyncExternalStore } from 'react';
import type { IsoDate } from '@/api/types';
import type { PriceMarker } from './priceAxis';

/** The day under a scrubbing finger or hovering mouse on the price chart. */
export interface PriceScrub {
  index: number;
  date: IsoDate;
  /** The moment on the chart of one day; shown instead of the date. */
  time?: string;
  /** `null` past the quotes (a day with trades only). */
  close: number | null;
  /** Shown markers of the spot that day belongs to (days closer than a pixel are one spot). */
  markers: PriceMarker[];
}

/**
 * Scrub position outside React state: the chart writes it on every new day, and only the few readers
 * (price headline, trade lines) re-render, not the whole page.
 */
export interface PriceScrubStore {
  get: () => PriceScrub | null;
  set: (value: PriceScrub | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createPriceScrubStore(): PriceScrubStore {
  let value: PriceScrub | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next) => {
      if (next?.index === value?.index) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function usePriceScrub(store: PriceScrubStore): PriceScrub | null {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
