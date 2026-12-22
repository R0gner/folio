import type { DividendsResponse } from '@/api/types';

/** What the columns of the matrix stand for: the years of the period or the months of one year. */
export type MatrixPeriod = 'years' | number;

export interface MatrixRow {
  kind: 'security' | 'interest' | 'total';
  /** The security's uuid, else the kind. */
  id: string;
  /** Only for a security; the view names the other rows. */
  name: string | null;
  /** One per column; null without a payment. */
  cells: (number | null)[];
  total: number;
}

export interface EarningsMatrix {
  /** Years (newest first) or months 1-12. */
  columns: number[];
  securities: MatrixRow[];
  /** Interest and the total of all earnings, below the securities in every order. */
  summary: MatrixRow[];
}

const orNull = (value: number | undefined): number | null => value || null;

/** Arranges the figures of the earnings report as securities by period; every number comes from the backend. */
export function earningsMatrix(data: DividendsResponse, period: MatrixPeriod): EarningsMatrix {
  const { calendar, byYear } = data;
  const interestOf = (year: number) => byYear.find((y) => y.year === year)?.interest;
  const securityRow = (s: DividendsResponse['bySecurity'][number], cells: (number | null)[], total: number): MatrixRow => ({
    kind: 'security',
    id: s.securityUuid,
    name: s.name,
    cells,
    total,
  });
  const summary = (interest: (number | null)[], interestTotal: number, all: (number | null)[], total: number): MatrixRow[] => [
    ...(interest.some((v) => v !== null) ? [{ kind: 'interest' as const, id: 'interest', name: null, cells: interest, total: interestTotal }] : []),
    { kind: 'total', id: 'total', name: null, cells: all, total },
  ];

  if (period === 'years') {
    const columns = calendar.years.map((y) => y.year);
    return {
      columns,
      securities: data.bySecurity.map((s) =>
        securityRow(s, columns.map((year) => s.years.find((y) => y.year === year)?.gross ?? null), s.totalAmount),
      ),
      // Nothing in the period: no rows, so that the list says so instead of showing a total of nothing.
      summary:
        columns.length > 0
          ? summary(
              columns.map((year) => orNull(interestOf(year))),
              data.totalInterest,
              calendar.years.map((y) => (y.paymentsCount > 0 ? y.gross : null)),
              calendar.grandGross,
            )
          : [],
    };
  }

  const year = calendar.years.find((y) => y.year === period);
  return {
    columns: Array.from({ length: 12 }, (_, i) => i + 1),
    securities: data.bySecurity.flatMap((s) => {
      const own = s.years.find((y) => y.year === period);
      return own ? [securityRow(s, own.months, own.gross)] : [];
    }),
    summary: year
      ? summary(
          year.months.map((m) => orNull(m.interest)),
          interestOf(period) ?? 0,
          year.months.map((m) => (m.paymentsCount > 0 ? m.gross : null)),
          year.gross,
        )
      : [],
  };
}
