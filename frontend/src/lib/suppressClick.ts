/**
 * Swallows the click that follows a touch which only closed a popover. Radix closes Select and
 * friends on pointerdown outside; on touch screens the browser then still delivers the click to
 * whatever lies underneath (a list row → navigation, the trigger → reopens).
 */
export function suppressNextClick(pointerType: string): void {
  if (pointerType === 'mouse') return;
  const swallow = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  document.addEventListener('click', swallow, { capture: true, once: true });
  // Taps that never produce a click (scroll starts) must not eat a later, unrelated one.
  setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 600);
}
