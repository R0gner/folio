interface Booking {
  type: string;
  portfolioName?: string | null;
  accountName?: string | null;
  counterpartyName?: string | null;
}

/** Depot and cash account of a booking for a list row; a transfer names both sides, "from → to". */
export function bookingPlace(booking: Booking): string {
  const own = [booking.portfolioName, booking.accountName].filter(Boolean).join(' · ');
  const other = booking.counterpartyName;
  if (!own || !other) return own;
  if (booking.type === 'TRANSFER_OUT') return `${own} → ${other}`;
  return booking.type === 'TRANSFER_IN' ? `${other} → ${own}` : own;
}
