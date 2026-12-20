import { NextFunction, Request, Response } from 'express';
import { Histogram, Registry, collectDefaultMetrics } from '@prometheus-io/client';

// Prometheus metrics for the API process, served at METRICS_PATH behind the ops Basic auth
// (ops-auth.ts). Each process has its own registry: under pm2 cluster mode, scrape every process
// (the app_instance label is pm2's NODE_APP_INSTANCE) or accept that a scrape through a load
// balancer sees one process. The worker process (src/worker.ts) serves no metrics.
export const METRICS_PATH = '/metrics';

interface IMetrics {
  registry: Registry;
  httpRequestDuration: Histogram<'method' | 'route' | 'status_code'>;
}

let metrics: IMetrics | undefined;

// Created on first use, so that importing setupServer (as tests do) starts no collection timers.
function getMetrics(): IMetrics {
  if (!metrics) {
    const registry = new Registry();
    registry.setDefaultLabels({ app_instance: process.env.NODE_APP_INSTANCE ?? '0' });
    collectDefaultMetrics({ register: registry });
    const httpRequestDuration = new Histogram({
      name: 'http_request_duration_seconds',
      help: 'Duration of HTTP requests in seconds, by method, route pattern and status code',
      labelNames: ['method', 'route', 'status_code'] as const,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [registry]
    });
    metrics = { registry, httpRequestDuration };
  }
  return metrics;
}

// Labels a request by its route pattern (`/api/v1/post/comments/:postId`), never the raw URL, so
// that ids don't each create a time series; requests that match no route share one label. The
// pattern is recorded when the router sets req.route: by the time the response finishes, an error
// that left the router has reset req.baseUrl, which would drop the `/api/v1` prefix.
function trackRoute(req: Request): () => string {
  let label = 'unmatched';
  let route: Request['route'] = req.route;
  Object.defineProperty(req, 'route', {
    configurable: true,
    enumerable: true,
    get: () => route,
    set(value: Request['route']) {
      route = value;
      if (value?.path) {
        label = `${req.baseUrl}${value.path}`;
      }
    }
  });
  return () => label;
}

/** Times every request. Register it before the routes. */
export function metricsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const end = getMetrics().httpRequestDuration.startTimer();
  const routeLabel = trackRoute(req);
  res.once('finish', () => end({ method: req.method, route: routeLabel(), status_code: `${res.statusCode}` }));
  next();
}

/** GET METRICS_PATH: the metrics in the Prometheus text format. */
export async function metricsHandler(_req: Request, res: Response): Promise<void> {
  const { registry } = getMetrics();
  res.set('Content-Type', registry.contentType);
  res.end(await registry.metrics());
}

/** For tests: forget the registry so the next use starts from zero. */
export function resetMetrics(): void {
  metrics?.registry.clear();
  metrics = undefined;
}
