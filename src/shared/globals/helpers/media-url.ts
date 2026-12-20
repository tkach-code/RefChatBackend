import { config } from '@root/config';

// Openinary serves every asset at `<base>/t/<path>`; transformed variants put a
// segment such as `w_200,h_200,c_fill` in front of the path.
const DELIVERY_PREFIX = '/t/';
const TRANSFORMATION_SEGMENT = /^[a-z]{1,4}_[^,/]+(,[a-z]{1,4}_[^,/]+)*$/;

/** Public URL of a stored asset, from its Openinary path (e.g. `posts/9f0c….png`). */
export function mediaUrl(publicId: string): string {
  const encodedPath = publicId.split('/').map(encodeURIComponent).join('/');
  return `${config.OPENINARY_PUBLIC_URL}${DELIVERY_PREFIX}${encodedPath}`;
}

/**
 * The Openinary path behind one of our delivery URLs, with any query string and
 * transformation segment dropped. Undefined for URLs of any other host.
 */
export function publicIdFromUrl(url: string): string | undefined {
  const prefix = `${config.OPENINARY_PUBLIC_URL}${DELIVERY_PREFIX}`;
  if (!url.startsWith(prefix)) {
    return undefined;
  }
  const segments: string[] = url.slice(prefix.length).split(/[?#]/)[0].split('/').filter(Boolean);
  if (segments.length > 1 && TRANSFORMATION_SEGMENT.test(segments[0])) {
    segments.shift();
  }
  if (!segments.length) {
    return undefined;
  }
  try {
    return segments.map(decodeURIComponent).join('/');
  } catch {
    return undefined;
  }
}

/**
 * Openinary has no asset versions. Media fields keep their `*Version` companion
 * (Cloudinary's `v<timestamp>`), so we store the upload time in seconds there:
 * clients can still use it to bust caches.
 */
export function mediaVersion(): string {
  return `${Math.floor(Date.now() / 1000)}`;
}
