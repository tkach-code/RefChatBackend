// App settings from ui/.env (read at build time, see .env.development.example).

const DEFAULT_GATEWAY_URL = 'http://localhost:8000';

/** The gateway's origin without a trailing slash, or the default when the setting is empty. */
export function gatewayUrlFrom(value: string | undefined): string {
  const url = (value ?? '').trim().replace(/\/+$/, '');
  return url || DEFAULT_GATEWAY_URL;
}

export const config = {
  /** The Kong gateway: the single entry point for API and Socket.IO requests. */
  gatewayUrl: gatewayUrlFrom(import.meta.env.VITE_GATEWAY_URL),
  /** Every API path starts with this. */
  get apiUrl(): string {
    return `${this.gatewayUrl}/api/v1`;
  }
};

/**
 * The address of an uploaded image or video: Openinary's files come through the gateway at
 * /media/t/{id} (doc/08-email-and-media.md). The version busts the browser cache after a replace.
 */
export function mediaUrl(publicId: string, version?: string): string {
  const path = publicId.split('/').map(encodeURIComponent).join('/');
  return `${config.gatewayUrl}/media/t/${path}${version ? `?v=${encodeURIComponent(version)}` : ''}`;
}
