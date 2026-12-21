import http from 'http';
import { AddressInfo } from 'net';
import express, { Application, Request, Response } from 'express';
import { ChatServer } from '@root/setupServer';

jest.mock('@service/queues/base.queue');

// The real security and body middleware of ChatServer, in its order, on a bare app.
type Middleware = { securityMiddleware(app: Application): void; standardMiddleware(app: Application): void };
type Echo = { first: unknown; second: unknown; body: unknown };

describe('HTTP parameter pollution', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app: Application = express();
    const chatServer = new ChatServer(app) as unknown as Middleware;
    chatServer.securityMiddleware(app);
    chatServer.standardMiddleware(app);
    // req.query is read twice: in Express 5 every read parses the URL again.
    app.all('/echo', (req: Request, res: Response) => {
      const first = req.query;
      res.json({ first, second: req.query, body: req.body });
    });
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  it('should keep the last value of a repeated query parameter on every read', async () => {
    const response = await fetch(`${baseUrl}/echo?page=1&page=2&q=a`);
    const { first, second } = (await response.json()) as Echo;
    expect(first).toEqual({ page: '2', q: 'a' });
    expect(second).toEqual({ page: '2', q: 'a' });
  });

  it('should keep the last value of a repeated urlencoded body field', async () => {
    const response = await fetch(`${baseUrl}/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'username=first&username=second&password=x'
    });
    const { body } = (await response.json()) as Echo;
    expect(body).toEqual({ username: 'second', password: 'x' });
  });

  it('should leave arrays in JSON bodies alone', async () => {
    const response = await fetch(`${baseUrl}/echo`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids: ['a', 'b'] })
    });
    const { body } = (await response.json()) as Echo;
    expect(body).toEqual({ ids: ['a', 'b'] });
  });
});
