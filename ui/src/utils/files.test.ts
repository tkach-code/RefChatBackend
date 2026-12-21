import { describe, expect, it } from 'vitest';
import { checkMediaFile, MAX_UPLOAD_BYTES } from '@/utils/files';

const file = (type: string, size = 10) => Object.defineProperty(new File(['x'], 'f', { type }), 'size', { value: size });

describe('checkMediaFile', () => {
  it('accepts images and videos within the limit', () => {
    expect(checkMediaFile(file('image/png'))).toEqual({ kind: 'image' });
    expect(checkMediaFile(file('video/mp4'))).toEqual({ kind: 'video' });
  });

  it('explains a wrong type or a file that is too large', () => {
    expect(checkMediaFile(file('application/pdf'))).toEqual({ error: 'Choose an image or a video file.' });
    expect(checkMediaFile(file('video/mp4'), ['image'])).toEqual({ error: 'Choose an image file.' });
    expect(checkMediaFile(file('image/png', MAX_UPLOAD_BYTES + 1))).toEqual({ error: 'Choose a file of 36 MB or less.' });
  });
});
