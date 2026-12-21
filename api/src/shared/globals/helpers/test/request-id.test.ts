import { NextFunction, Request, Response } from 'express';
import { requestId } from '@global/helpers/request-id';

const run = (header?: string) => {
  const req = { get: jest.fn(() => header) } as unknown as Request;
  const res = { locals: {}, setHeader: jest.fn() } as unknown as Response;
  const next: NextFunction = jest.fn();
  requestId(req, res, next);
  return { res, next };
};

describe('requestId', () => {
  it('should keep the id the gateway set and echo it', () => {
    const { res, next } = run('7f8a3c2e-1b4d-4e5f-9a0b-c1d2e3f4a5b6');
    expect(res.locals.requestId).toBe('7f8a3c2e-1b4d-4e5f-9a0b-c1d2e3f4a5b6');
    expect(res.setHeader).toHaveBeenCalledWith('X-Request-ID', '7f8a3c2e-1b4d-4e5f-9a0b-c1d2e3f4a5b6');
    expect(next).toHaveBeenCalled();
  });

  it('should make a new id when there is none', () => {
    const { res } = run(undefined);
    expect(res.locals.requestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('should replace an id that could forge log lines or headers', () => {
    for (const bad of ['two words', 'line\nbreak', 'x'.repeat(129), '']) {
      const { res } = run(bad);
      expect(res.locals.requestId).not.toBe(bad);
      expect(res.locals.requestId).toHaveLength(36);
    }
  });
});
