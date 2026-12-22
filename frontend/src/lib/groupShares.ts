import { parseNumber } from '@/lib/numberInput';

/** A typed ownership share in percent; null unless it is 0.01 to 100 with at most two decimals, as PP stores it. */
export function parseShare(text: string, locale: string): number | null {
  const n = parseNumber(text, locale);
  if (n === null || n < 0.01 || n > 100) return null;
  const rounded = Math.round(n * 100) / 100;
  return Math.abs(rounded - n) < 1e-9 ? rounded : null;
}

/** The chosen depots and accounts as the API takes them; null while none is chosen or a share is no usable number. */
export function groupElements(shares: Record<string, string>, locale: string): { uuid: string; sharePercent: number }[] | null {
  const out: { uuid: string; sharePercent: number }[] = [];
  for (const [uuid, text] of Object.entries(shares)) {
    const sharePercent = parseShare(text, locale);
    if (sharePercent === null) return null;
    out.push({ uuid, sharePercent });
  }
  return out.length > 0 ? out : null;
}
