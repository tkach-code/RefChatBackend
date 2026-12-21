import { config } from '@/config';
import { ApiError } from './errors';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface RequestOptions {
  body?: unknown;
  signal?: AbortSignal;
  /** Let the request finish after the page is closed (small bodies only). */
  keepalive?: boolean;
}

const DEFAULT_MESSAGES: Record<number, string> = {
  413: 'Request too large',
  429: 'Too many requests'
};

/**
 * Sends a request to the API through the gateway (config.apiUrl) with the session cookie, and returns
 * the parsed JSON body. Throws ApiError for an error status, or with status 0 when nothing answered.
 */
export async function request<T>(method: Method, path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  let response: Response;
  try {
    response = await fetch(`${config.apiUrl}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
      keepalive: options.keepalive
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') {
      throw error;
    }
    throw new ApiError(0, 'The server could not be reached');
  }
  const text = await response.text();
  let body: unknown = undefined;
  try {
    body = text ? JSON.parse(text) : undefined;
  } catch {
    // Kong's own errors and proxies can answer with text.
  }
  if (!response.ok) {
    const message = (body as { message?: unknown } | undefined)?.message;
    throw new ApiError(
      response.status,
      typeof message === 'string' && message ? message : (DEFAULT_MESSAGES[response.status] ?? response.statusText)
    );
  }
  return body as T;
}

/**
 * Like request, for a body with a file in it: reports how much of the body has been sent (0 to 1),
 * which fetch can't. Same credentials, errors and result.
 */
export function upload<T>(method: 'POST' | 'PUT', path: string, body: unknown, onProgress?: (sent: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${config.apiUrl}${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(event.loaded / event.total);
      }
    };
    xhr.onerror = () => reject(new ApiError(0, 'The server could not be reached'));
    xhr.onload = () => {
      let parsed: unknown = undefined;
      try {
        parsed = xhr.responseText ? JSON.parse(xhr.responseText) : undefined;
      } catch {
        // Kong's own errors can answer with text.
      }
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(parsed as T);
        return;
      }
      const message = (parsed as { message?: unknown } | undefined)?.message;
      reject(new ApiError(xhr.status, typeof message === 'string' && message ? message : (DEFAULT_MESSAGES[xhr.status] ?? xhr.statusText)));
    };
    xhr.send(JSON.stringify(body));
  });
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, { signal }),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, { body }),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  delete: <T>(path: string) => request<T>('DELETE', path)
};
