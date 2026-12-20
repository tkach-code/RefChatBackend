import { Request, Response } from 'express';
import { config } from '@root/config';
import { opsAuth } from '@global/helpers/ops-auth';

const basic = (username: string, password: string): string => `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;

const mockRequest = (authorization?: string): Request => ({ headers: { authorization }, originalUrl: '/queues' }) as unknown as Request;

const mockResponse = (): Response => {
  const res: Response = {} as Response;
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  res.set = jest.fn().mockReturnValue(res);
  return res;
};

describe('opsAuth', () => {
  const saved = { NODE_ENV: config.NODE_ENV, OPS_USERNAME: config.OPS_USERNAME, OPS_PASSWORD: config.OPS_PASSWORD };

  afterEach(() => {
    Object.assign(config, saved);
  });

  it('should allow requests in development when no password is set', () => {
    Object.assign(config, { NODE_ENV: 'development', OPS_PASSWORD: '' });
    const next = jest.fn();
    opsAuth(mockRequest(), mockResponse(), next);
    expect(next).toHaveBeenCalled();
  });

  it('should hide the pages outside development when no password is set', () => {
    Object.assign(config, { NODE_ENV: 'production', OPS_PASSWORD: '' });
    const res = mockResponse();
    const next = jest.fn();
    opsAuth(mockRequest(basic('admin', '')), res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(404);
  });

  it('should ask for credentials when they are missing or wrong', () => {
    Object.assign(config, { NODE_ENV: 'production', OPS_USERNAME: 'admin', OPS_PASSWORD: 's3cret:pass' });
    for (const authorization of [undefined, basic('admin', 'wrong'), basic('other', 's3cret:pass'), 'Bearer token']) {
      const res = mockResponse();
      const next = jest.fn();
      opsAuth(mockRequest(authorization), res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.set).toHaveBeenCalledWith('WWW-Authenticate', expect.stringContaining('Basic'));
    }
  });

  it('should allow the right credentials, including a password with a colon', () => {
    Object.assign(config, { NODE_ENV: 'production', OPS_USERNAME: 'admin', OPS_PASSWORD: 's3cret:pass' });
    const next = jest.fn();
    opsAuth(mockRequest(basic('admin', 's3cret:pass')), mockResponse(), next);
    expect(next).toHaveBeenCalled();
  });
});
