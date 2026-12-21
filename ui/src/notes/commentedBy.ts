/** "Commented by Ana", "Ana and Bo", "Ana, Bo and 3 others". */
export function commentedBy(names: string[]): string {
  if (names.length <= 2) {
    return `Commented by ${names.join(' and ')}`;
  }
  const others = names.length - 2;
  return `Commented by ${names.slice(0, 2).join(', ')} and ${others} ${others === 1 ? 'other' : 'others'}`;
}
