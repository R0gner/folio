/**
 * The one source of the layout's width boundaries (docs/design-system.md "Breakpoints"): phone, then
 * tablet, desktop and wide "from" these widths. They are Tailwind's `md`, `lg` and `xl`
 * (`breakpoints.test.ts` compares them), in rem like Tailwind's, so JS and CSS switch at the same width
 * under any browser font size. Layout never depends on the height.
 */
export const BREAKPOINT_REM = { tablet: 48, desktop: 64, wide: 80 } as const;

/** Tailwind `md`: tables instead of cards, dialogs instead of bottom sheets. */
export const FROM_TABLET = `(width >= ${BREAKPOINT_REM.tablet}rem)`;
/** Tailwind `max-md`: phone layout, the exact complement of `FROM_TABLET`. */
export const BELOW_TABLET = `(width < ${BREAKPOINT_REM.tablet}rem)`;
/** Tailwind `lg`: two panes side by side (`SplitView`, `MaskLayout`). */
export const FROM_DESKTOP = `(width >= ${BREAKPOINT_REM.desktop}rem)`;
/** Tailwind `xl`: wide desktop where secondary columns and full-precision matrix totals fit. */
export const FROM_WIDE = `(width >= ${BREAKPOINT_REM.wide}rem)`;

/** One-off check in an event handler or effect; components that render by it use `useMediaQuery`. */
export const matchesMedia = (query: string): boolean => window.matchMedia(query).matches;
