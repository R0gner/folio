/** History state of a form that opened inside its list: closing it goes back to that entry, and the page does not scroll. */
export const OPENED_IN_PLACE = { openedInPlace: true };

export function openedInPlace(state: unknown): boolean {
  return (state as { openedInPlace?: boolean } | null)?.openedInPlace === true;
}
