import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Avatar } from '@/components/Avatar';
import { contrastRatio, inkReadableOn, textColorOn } from '@/utils/color';

describe('Avatar', () => {
  it('shows the initial on the avatar color when there is no picture', () => {
    render(<Avatar username="mira" avatarColor="#a43d32" label="Mira" />);
    const avatar = screen.getByRole('img', { name: 'Mira' });
    expect(avatar).toHaveTextContent('M');
    expect(avatar).toHaveStyle({ background: '#a43d32', color: '#ffffff' });
  });

  it('falls back to the initial when the picture fails to load', () => {
    const { container } = render(<Avatar username="mira" profilePicture="http://localhost:8000/media/t/x.png" />);
    const image = container.querySelector('img')!;
    expect(image).toHaveAttribute('alt', '');
    fireEvent.error(image);
    expect(container.querySelector('img')).toBeNull();
    expect(container).toHaveTextContent('M');
  });
});

describe('textColorOn', () => {
  it('picks the color with more contrast', () => {
    expect(textColorOn('#f3e2db')).toBe('#292821');
    expect(textColorOn('#1a237e')).toBe('#ffffff');
    expect(textColorOn('not a color')).toBe('#ffffff');
  });
});

describe('contrastRatio', () => {
  it('measures WCAG contrast, and whether ink text reads on a tint', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 0);
    expect(contrastRatio('#fff', 'nope')).toBeNull();
    expect(inkReadableOn('#e4ecdf')).toBe(true);
    expect(inkReadableOn('#f44336')).toBe(false);
  });
});
