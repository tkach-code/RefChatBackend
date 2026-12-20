import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { config } from '@root/config';

// Ops pages that must not be public: Bull Board can retry and delete jobs.
export const OPS_PATHS: string[] = ['/queues', '/api-monitoring', '/env'];

function sameSecret(a: string, b: string): boolean {
  const hash = (value: string): Buffer => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(hash(a), hash(b));
}

// HTTP Basic auth with OPS_USERNAME / OPS_PASSWORD. Without OPS_PASSWORD the pages are open
// in development and hidden (404) everywhere else.
export function opsAuth(req: Request, res: Response, next: NextFunction): void {
  if (!config.OPS_PASSWORD) {
    if (config.NODE_ENV === 'development') {
      return next();
    }
    res.status(HTTP_STATUS.NOT_FOUND).json({ message: `${req.originalUrl} not found` });
    return;
  }

  const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
  const [username, ...rest] = Buffer.from(encoded ?? '', 'base64')
    .toString('utf8')
    .split(':');
  const password: string = rest.join(':');
  if (scheme === 'Basic' && sameSecret(username, `${config.OPS_USERNAME}`) && sameSecret(password, config.OPS_PASSWORD)) {
    return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="ops", charset="UTF-8"');
  res.status(HTTP_STATUS.UNAUTHORIZED).json({ message: 'Authentication required', status: 'error', statusCode: HTTP_STATUS.UNAUTHORIZED });
}
