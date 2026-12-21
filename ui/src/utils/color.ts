// Color contrast (WCAG 2.x relative luminance), for colors that come from users: avatar colors and a
// post's background tint.

const INK = '#292821';

/** The contrast ratio of two colors, 1 to 21; null when either is not a hex color. */
export function contrastRatio(first: string, second: string): number | null {
  const a = parseHex(first);
  const b = parseHex(second);
  if (!a || !b) {
    return null;
  }
  const [light, dark] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** The text color (ink or white) that reads best on a background: higher contrast wins. */
export function textColorOn(background: string): string {
  const onWhite = contrastRatio(background, '#ffffff');
  const onInk = contrastRatio(background, INK);
  if (onWhite === null || onInk === null) {
    return '#ffffff';
  }
  return onInk >= onWhite ? INK : '#ffffff';
}

/** Whether ink body text is readable (4.5:1) on this background. */
export function inkReadableOn(background: string): boolean {
  return (contrastRatio(background, INK) ?? 0) >= 4.5;
}

function parseHex(color: string): [number, number, number] | null {
  const hex = color.trim().replace(/^#/, '');
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) {
    return null;
  }
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}
