import theme from 'tailwindcss/defaultTheme';
import { expect, it } from 'vitest';
import { BREAKPOINT_REM } from './breakpoints';

it('has the same boundaries as the Tailwind variants md, lg and xl', () => {
  const { md, lg, xl } = theme.screens;
  expect([md, lg, xl]).toEqual(Object.values(BREAKPOINT_REM).map((rem) => `${rem}rem`));
});
