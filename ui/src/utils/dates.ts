/** "Today / 21 Dec" for the date given (default now). */
export function todayLabel(date: Date = new Date()): string {
  const day = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `Today / ${day}`;
}
