export type PeriodKind = 'week' | 'month' | 'custom';
export const shiftDay = (day: string, amount: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + amount);
  return d.toISOString().slice(0, 10);
};
export function periodBounds(kind: PeriodKind, anchor: string, offset: number, customFrom: string, customThrough: string) {
  if (kind === 'custom') return {from: customFrom, to: customThrough ? shiftDay(customThrough, 1) : ''};
  const d = new Date(`${anchor}T12:00:00Z`);
  if (kind === 'week') {
    const from = shiftDay(anchor, -((d.getUTCDay() + 6) % 7) + offset * 7);
    return {from, to: shiftDay(from, 7)};
  }
  const year = d.getUTCFullYear(), month = d.getUTCMonth() + offset;
  return {from: new Date(Date.UTC(year, month, 1, 12)).toISOString().slice(0,10), to: new Date(Date.UTC(year, month + 1, 1, 12)).toISOString().slice(0,10)};
}
