import { randomUUID } from 'crypto';
import Logger from 'bunyan';
import { config } from '@root/config';
import { BadRequestError, ServerError } from '@global/helpers/error-handler';
import { mediaUrl, mediaVersion } from '@global/helpers/media-url';

const log: Logger = config.createLogger('mediaUpload');

export type MediaFolder = 'profile' | 'background' | 'posts' | 'chat';

export interface IMediaUploadResult {
  /** Openinary storage path, e.g. `posts/9f0c….png`. Stored in the `*Id` fields. */
  publicId: string;
  /** Upload time in seconds. Stored in the `*Version` fields. */
  version: string;
  /** Public delivery URL. */
  url: string;
}

interface IOpeninaryUploadResponse {
  success?: boolean;
  files?: { filename: string; path: string; url: string }[];
  errors?: { filename: string; error: string }[];
  error?: string;
  message?: string;
}

type MediaKind = 'image' | 'video';

// Openinary picks the file type from the name's extension and checks it against the content.
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm'
};

const UPLOAD_FAILED = 'File upload: Error occurred. Try again.';

export function uploadImage(file: string, folder: MediaFolder): Promise<IMediaUploadResult> {
  return upload(file, folder, 'image');
}

export function uploadVideo(file: string, folder: MediaFolder): Promise<IMediaUploadResult> {
  return upload(file, folder, 'video');
}

/** Decodes a base64 data URL (what clients send) into its MIME type and bytes. */
export function parseDataUrl(file: string): { mimeType: string; data: Buffer } | undefined {
  const match = /^data:([\w.+-]+\/[\w.+-]+)((?:;[\w-]+=[\w.-]+)*);base64,/i.exec(file.trim());
  if (!match) {
    return undefined;
  }
  return {
    mimeType: match[1].toLowerCase(),
    data: Buffer.from(file.trim().slice(match[0].length), 'base64')
  };
}

async function upload(file: string, folder: MediaFolder, kind: MediaKind): Promise<IMediaUploadResult> {
  const parsed = typeof file === 'string' ? parseDataUrl(file) : undefined;
  if (!parsed || !parsed.data.length) {
    throw new BadRequestError(`File upload: the ${kind} must be a base64 data URL.`);
  }
  const extension: string | undefined = EXTENSIONS[parsed.mimeType];
  if (!extension || !parsed.mimeType.startsWith(`${kind}/`)) {
    throw new BadRequestError(`File upload: ${parsed.mimeType} is not a supported ${kind} type.`);
  }

  // Openinary never overwrites: a name already taken gets a " (1)" suffix. Unique
  // names keep every asset, and every URL handed out, stable.
  const name = `${randomUUID()}.${extension}`;
  const form = new FormData();
  form.append('folder', folder);
  form.append('names', name);
  form.append('files', new Blob([new Uint8Array(parsed.data)], { type: parsed.mimeType }), name);

  let response: Response;
  try {
    response = await fetch(`${config.OPENINARY_URL}/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.OPENINARY_API_KEY}` },
      body: form
    });
  } catch (error) {
    log.error({ err: error }, 'Openinary is unreachable');
    throw new ServerError(UPLOAD_FAILED);
  }

  const body: IOpeninaryUploadResponse | undefined = (await response.json().catch(() => undefined)) as IOpeninaryUploadResponse | undefined;
  const uploaded = response.ok && body?.success ? body.files?.[0] : undefined;
  if (!uploaded?.path) {
    log.error({ status: response.status, body }, 'Openinary upload failed');
    // Per-file errors (bad type, too large) are the client's to fix; anything else is ours.
    const fileError: string | undefined = body?.errors?.[0]?.error;
    throw fileError ? new BadRequestError(`File upload: ${fileError}`) : new ServerError(UPLOAD_FAILED);
  }

  return { publicId: uploaded.path, version: mediaVersion(), url: mediaUrl(uploaded.path) };
}

// Only paths this app created: `<folder>/<uuid>.<ext>`. Openinary deletes folders recursively, so an
// empty or partial path must never reach DELETE /storage.
const DELETABLE_PATH = /^(profile|background|posts|chat)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.[a-z0-9]+$/;

export const isDeletableMediaPath = (path: unknown): path is string => typeof path === 'string' && DELETABLE_PATH.test(path);

/** Deletes an uploaded file and its cached variants. Unknown paths are ignored; a 404 counts as deleted. */
export async function deleteMedia(path: string): Promise<boolean> {
  if (!isDeletableMediaPath(path)) {
    log.warn({ path }, 'Not deleting a media path this app did not create');
    return false;
  }
  const response: Response = await fetch(`${config.OPENINARY_URL}/storage/${path}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${config.OPENINARY_API_KEY}` }
  });
  if (response.ok || response.status === 404) {
    return response.ok;
  }
  log.error({ status: response.status, path }, 'Openinary delete failed');
  throw new ServerError('File delete: Error occurred. Try again.');
}
