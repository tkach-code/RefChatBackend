import { textColorOn } from '@/components/avatarColors';

/** Avatar colors offered at sign-up: each carries a white or ink initial at 4.5:1 or more. */
export const AVATAR_COLORS: { value: string; name: string }[] = [
  { value: '#a43d32', name: 'Vermilion' },
  { value: '#38644b', name: 'Pine' },
  { value: '#235c9e', name: 'Ink blue' },
  { value: '#6b4f8a', name: 'Plum' },
  { value: '#8a5a2b', name: 'Walnut' },
  { value: '#2f6f73', name: 'Teal' },
  { value: '#5c5a52', name: 'Graphite' },
  { value: '#9c3d6b', name: 'Berry' }
];

/** The API requires an avatar image: the user's initial on their color, as a PNG data URL. */
export function drawAvatar(username: string, color: string, size = 256): string {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('Canvas is not available');
  }
  context.fillStyle = color;
  context.fillRect(0, 0, size, size);
  context.fillStyle = textColorOn(color);
  context.font = `600 ${Math.round(size * 0.48)}px Georgia, 'Times New Roman', serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText((username.trim()[0] ?? '?').toUpperCase(), size / 2, size / 2 + size * 0.03);
  return canvas.toDataURL('image/png');
}

/** The most an upload may weigh: the gateway refuses bodies over 50 MB. */
export const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

/** Reads a chosen file as a data URL, as the API takes images. */
export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsDataURL(file);
  });
}
