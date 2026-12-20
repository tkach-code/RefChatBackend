import { randomUUID } from 'crypto';
import { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-ID';
// What a request id may look like: Kong's UUIDs and other common formats, but no spaces or control
// characters to forge log lines or headers with.
const VALID_REQUEST_ID = /^[\w.:-]{1,128}$/;

/**
 * Gives every request an id: the X-Request-ID the gateway set (doc/14-api-gateway.md), or a new
 * UUID when the API is called directly. It is echoed in the response and kept in
 * `res.locals.requestId`, so error logs can name it.
 */
export function requestId(req: Request, res: Response, next: NextFunction): void {
  const incoming: string | undefined = req.get(REQUEST_ID_HEADER);
  const id: string = incoming && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.locals.requestId = id;
  res.setHeader(REQUEST_ID_HEADER, id);
  next();
}
