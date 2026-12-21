import fs from 'fs';
import path from 'path';
import { API_DIR, REQUESTS_FILE } from './config';
import type { RecordedRequest } from './client';

// The endpoint inventory, read from the source (no import of the app, which would connect to Redis):
// the routes the API serves, the requests in api/endpoints/*.http, and the requests the e2e suite sent.

export interface Route {
  method: string;
  /** Express path, e.g. /api/v1/post/:postId */
  path: string;
  /** Where it is defined, relative to api/ */
  source: string;
  pattern: RegExp;
}

export interface HttpFileRequest {
  method: string;
  path: string;
  /** file:line, relative to api/ */
  location: string;
}

const SRC_DIR = path.join(API_DIR, 'src');
export const HTTP_FILES_DIR = path.join(API_DIR, 'endpoints');
const METHODS = 'get|post|put|delete|patch|head|options';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const relative = (file: string): string => path.relative(API_DIR, file).split(path.sep).join('/');

function toPattern(routePath: string): RegExp {
  const source = routePath
    .split('/')
    .map((segment) => (segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    .join('/');
  // Express matches case-insensitively and allows a trailing slash.
  return new RegExp(`^${source}/?$`, 'i');
}

function routeFiles(): string[] {
  const featuresDir = path.join(SRC_DIR, 'features');
  return fs
    .readdirSync(featuresDir)
    .map((feature) => path.join(featuresDir, feature, 'routes'))
    .filter((dir) => fs.existsSync(dir))
    .flatMap((dir) =>
      fs
        .readdirSync(dir)
        .filter((file) => file.endsWith('.ts'))
        .map((file) => path.join(dir, file))
    );
}

/** Every route the API serves, in the order Express tries them (the first match wins). */
export function discoverRoutes(): Route[] {
  const routes: Route[] = [];
  const add = (method: string, routePath: string, source: string): void => {
    if (!routes.some((route) => route.method === method && route.path === routePath)) {
      routes.push({ method, path: routePath, source, pattern: toPattern(routePath) });
    }
  };

  // Ops pages (setupServer.ts mounts them before the routes): GET only, behind the ops Basic auth.
  const opsFile = path.join(SRC_DIR, 'shared', 'globals', 'helpers', 'ops-auth.ts');
  const opsPaths = /OPS_PATHS[^=]*=\s*\[([^\]]*)\]/.exec(read(opsFile))?.[1] ?? '';
  for (const [, opsPath] of opsPaths.matchAll(/'([^']+)'/g)) {
    add('GET', opsPath, relative(opsFile));
  }

  // Feature routers: which export each file defines, then where routes.ts mounts it.
  const routerFiles = new Map<string, string>();
  for (const file of routeFiles()) {
    for (const [, name] of read(file).matchAll(/export const (\w+)/g)) {
      routerFiles.set(name, file);
    }
  }
  const routesTs = read(path.join(SRC_DIR, 'routes.ts'));
  const basePath = /const BASE_PATH\s*=\s*'([^']*)'/.exec(routesTs)?.[1] ?? '';
  for (const [, mount, routerName] of routesTs.matchAll(/app\.use\(\s*(BASE_PATH|'[^']*')\s*,[^;]*?(\w+)\.routes\(\)/g)) {
    const prefix = mount === 'BASE_PATH' ? basePath : mount.slice(1, -1);
    const file = routerFiles.get(routerName);
    if (!file) {
      throw new Error(`routes.ts mounts ${routerName}, but no route file exports it`);
    }
    const routeRegex = new RegExp(`this\\.router\\.(${METHODS})\\(\\s*'([^']+)'`, 'g');
    for (const [, method, routePath] of read(file).matchAll(routeRegex)) {
      add(method.toUpperCase(), `${prefix}${routePath}`, relative(file));
    }
  }
  return routes;
}

/** The route Express would run for this request, if any. */
export function matchRoute(routes: Route[], method: string, requestPath: string): Route | undefined {
  const pathname = requestPath.split('?')[0];
  return routes.find((route) => route.method === method.toUpperCase() && route.pattern.test(pathname));
}

export function httpFiles(): string[] {
  return fs
    .readdirSync(HTTP_FILES_DIR)
    .filter((file) => file.endsWith('.http'))
    .sort()
    .map((file) => path.join(HTTP_FILES_DIR, file));
}

/**
 * The requests in the .http files (VS Code REST Client / JetBrains format). File variables with a
 * literal value (@baseUrl, @urlPath, ...) are filled in; values that come from responses become `X`.
 */
export function parseHttpFiles(): HttpFileRequest[] {
  const requests: HttpFileRequest[] = [];
  const requestLine = new RegExp(`^(${METHODS})\\s+(\\S+)(\\s+HTTP/[\\d.]+)?\\s*$`, 'i');
  for (const file of httpFiles()) {
    const variables = new Map<string, string>();
    read(file)
      .split(/\r?\n/)
      .forEach((line, index) => {
        const variable = /^@([\w-]+)\s*=\s*(.*)$/.exec(line);
        if (variable) {
          variables.set(variable[1], variable[2].trim());
          return;
        }
        const request = requestLine.exec(line);
        if (!request) {
          return;
        }
        let url = request[2];
        for (let pass = 0; pass < 5; pass++) {
          url = url.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (whole, name: string) => {
            const value = variables.get(name);
            return value !== undefined && !value.includes('{{') ? value : whole;
          });
        }
        url = url.replace(/\{\{[^}]*\}\}/g, 'X');
        const pathname = url.replace(/^[a-z]+:\/\/[^/]+/i, '').split('?')[0];
        requests.push({ method: request[1].toUpperCase(), path: pathname, location: `${relative(file)}:${index + 1}` });
      });
  }
  return requests;
}

/** The requests the last e2e run sent (lib/client.ts writes them). */
export function readRecordedRequests(): RecordedRequest[] {
  if (!fs.existsSync(REQUESTS_FILE)) {
    return [];
  }
  return read(REQUESTS_FILE)
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line) as RecordedRequest);
}

export type EndpointStatus = 'PASS' | 'FAIL' | 'NO 2XX' | 'UNTESTED';

export interface EndpointRow {
  route: Route;
  httpRequests: HttpFileRequest[];
  e2eRequests: RecordedRequest[];
  /** Absent when no e2e results are known (the static check). */
  status?: EndpointStatus;
}

export interface EndpointReport {
  rows: EndpointRow[];
  /** .http requests that no route serves: a typo, or an endpoint that was removed. */
  unmatchedHttp: HttpFileRequest[];
  /** e2e requests that no route serves, other than deliberate 404 checks. */
  unmatchedE2e: RecordedRequest[];
}

/**
 * Builds the report. `testPassed` tells whether the test that sent a request passed; without it (the
 * static check) rows have no status.
 */
export function buildReport(testPassed?: (request: RecordedRequest) => boolean): EndpointReport {
  const routes = discoverRoutes();
  const rows: EndpointRow[] = routes.map((route) => ({ route, httpRequests: [], e2eRequests: [] }));
  const rowFor = (route: Route): EndpointRow => rows[routes.indexOf(route)];

  const unmatchedHttp: HttpFileRequest[] = [];
  for (const request of parseHttpFiles()) {
    const route = matchRoute(routes, request.method, request.path);
    if (route) {
      rowFor(route).httpRequests.push(request);
    } else {
      unmatchedHttp.push(request);
    }
  }

  const unmatchedE2e: RecordedRequest[] = [];
  for (const request of readRecordedRequests()) {
    const route = matchRoute(routes, request.method, request.path);
    if (route) {
      rowFor(route).e2eRequests.push(request);
    } else if (request.status !== 404) {
      unmatchedE2e.push(request);
    }
  }

  if (testPassed) {
    for (const row of rows) {
      if (!row.e2eRequests.length) {
        row.status = 'UNTESTED';
      } else if (row.e2eRequests.some((request) => !testPassed(request))) {
        row.status = 'FAIL';
      } else {
        row.status = row.e2eRequests.some((request) => request.status >= 200 && request.status < 300) ? 'PASS' : 'NO 2XX';
      }
    }
  }
  return { rows, unmatchedHttp, unmatchedE2e };
}

/** The report as text, and the problems that should fail the run. */
export function formatReport(report: EndpointReport, useColor: boolean): { text: string; problems: string[] } {
  const paint = (code: number, value: string): string => (useColor ? `\u001b[${code}m${value}\u001b[0m` : value);
  const colors: Record<EndpointStatus, number> = { PASS: 32, FAIL: 31, 'NO 2XX': 33, UNTESTED: 33 };
  const withStatus = report.rows.some((row) => row.status);
  const width = Math.max(...report.rows.map((row) => row.route.path.length));

  const lines: string[] = [];
  lines.push('Endpoints: e2e result, requests in api/endpoints/*.http, requests sent by the e2e suite');
  lines.push(
    `${withStatus ? 'RESULT    ' : ''}${'METHOD'.padEnd(7)} ${'PATH'.padEnd(width)}  ${'.http file'.padEnd(18)}  e2e requests (status codes)`
  );
  for (const row of report.rows) {
    const httpNames = [...new Set(row.httpRequests.map((request) => request.location.split('/').pop()!.split('.http')[0]))];
    const codes = [...new Set(row.e2eRequests.map((request) => request.status))].sort();
    const status = row.status ? paint(colors[row.status], row.status.padEnd(8)) + '  ' : '';
    const http = httpNames.length
      ? `${httpNames[0]}${httpNames.length > 1 ? ` +${httpNames.length - 1}` : ''}`.padEnd(18)
      : paint(31, 'missing'.padEnd(18));
    lines.push(
      `${status}${row.route.method.padEnd(7)} ${row.route.path.padEnd(width)}  ${http}  ` +
        (row.e2eRequests.length ? `${row.e2eRequests.length} (${codes.join(', ')})` : '-')
    );
  }

  const problems: string[] = [];
  for (const row of report.rows) {
    const name = `${row.route.method} ${row.route.path}`;
    if (!row.httpRequests.length) {
      problems.push(`${name} has no request in api/endpoints/*.http (defined in ${row.route.source})`);
    }
    if (row.status === 'UNTESTED') {
      problems.push(`${name} is not tested by the e2e suite`);
    } else if (row.status === 'FAIL') {
      problems.push(`${name}: a test that calls it failed`);
    } else if (row.status === 'NO 2XX') {
      problems.push(`${name} never answered 2xx in the e2e suite: only error cases are tested`);
    }
  }
  for (const request of report.unmatchedHttp) {
    problems.push(`${request.location}: ${request.method} ${request.path} matches no route of the API`);
  }
  for (const request of report.unmatchedE2e) {
    problems.push(`e2e ${request.method} ${request.path} (HTTP ${request.status}) matches no route of the API`);
  }

  const passed = report.rows.filter((row) => row.status === 'PASS').length;
  lines.push('');
  lines.push(
    withStatus
      ? `${passed}/${report.rows.length} endpoints pass; ${report.rows.filter((row) => row.httpRequests.length).length}/${report.rows.length} have .http requests`
      : `${report.rows.filter((row) => row.httpRequests.length).length}/${report.rows.length} endpoints have .http requests; ` +
          `${report.rows.filter((row) => row.e2eRequests.length).length}/${report.rows.length} were called by the last e2e run`
  );
  if (problems.length) {
    lines.push('');
    lines.push(paint(31, `${problems.length} problem(s):`));
    lines.push(...problems.map((problem) => `  - ${problem}`));
  }
  return { text: lines.join('\n'), problems };
}
