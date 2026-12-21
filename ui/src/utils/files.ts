// Files the user picks are sent to the API as base64 data URLs inside JSON.

/**
 * The largest file the UI sends: the gateway refuses upload bodies over 50 MB, and base64 makes a file
 * a third larger, so 36 MB of file stays under the limit with room for the rest of the body.
 */
export const MAX_UPLOAD_BYTES = 36 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = '36 MB';

/** Reads a chosen file as a data URL, as the API takes images and videos. */
export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsDataURL(file);
  });
}

export type MediaKind = 'image' | 'video';

/** The kind of a chosen file, or an explanation of why it can't be sent. */
export function checkMediaFile(file: File, allowed: MediaKind[] = ['image', 'video']): { kind: MediaKind } | { error: string } {
  const kind: MediaKind | null = file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : null;
  if (!kind || !allowed.includes(kind)) {
    return {
      error: allowed.length === 1 ? `Choose ${allowed[0] === 'image' ? 'an image' : 'a video'} file.` : 'Choose an image or a video file.'
    };
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return { error: `Choose a file of ${MAX_UPLOAD_LABEL} or less.` };
  }
  return { kind };
}
