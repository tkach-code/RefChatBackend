import http from 'http';
import { AddressInfo } from 'net';
import express, { Application, Request, Response, Router } from 'express';
import { ChatServer } from '@root/setupServer';
import { resetMetrics } from '@global/helpers/metrics';

jest.mock('@service/queues/base.queue');

// The real metrics and error handling of ChatServer, in its order, around a stand-in router.
type Middleware = { apiMonitoring(app: Application): void; globalErrorHandler(app: Application): void };

describe('metrics', () => {
  let server: http.Server;
  let baseUrl: string;

  beforeAll(async () => {
    resetMetrics();
    const app: Application = express();
    const chatServer = new ChatServer(app) as unknown as Middleware;
    chatServer.apiMonitoring(app);
    const router: Router = express.Router();
    router.get('/post/:postId', (_req: Request, res: Response) => {
      res.json({ ok: true });
    });
    router.get('/broken/:postId', async () => {
      throw new Error('broken');
    });
    app.use('/api/v1', router);
    chatServer.globalErrorHandler(app);
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
    resetMetrics();
  });

  it('should time requests by route pattern and status, including failed and unmatched ones', async () => {
    await fetch(`${baseUrl}/api/v1/post/1`);
    await fetch(`${baseUrl}/api/v1/post/2`);
    await fetch(`${baseUrl}/api/v1/broken/3`);
    await fetch(`${baseUrl}/no/such/path`);

    const response = await fetch(`${baseUrl}/metrics`);
    const text = await response.text();

    expect(response.status).toEqual(200);
    expect(response.headers.get('content-type')).toContain('text/plain');
    const count = (labels: string): string | undefined =>
      text.split('\n').find((line) => line.startsWith(`http_request_duration_seconds_count{app_instance="0",${labels}}`));
    expect(count('method="GET",route="/api/v1/post/:postId",status_code="200"')).toMatch(/ 2$/);
    // The error handler runs after the router has reset req.baseUrl: the prefix must still be there.
    expect(count('method="GET",route="/api/v1/broken/:postId",status_code="500"')).toMatch(/ 1$/);
    expect(count('method="GET",route="unmatched",status_code="404"')).toMatch(/ 1$/);
    // No time series per raw URL.
    expect(text).not.toContain('/api/v1/post/1');
    // Default Node.js metrics.
    expect(text).toContain('nodejs_eventloop_lag_seconds');
  });
});
