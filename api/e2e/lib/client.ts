/* eslint-disable @typescript-eslint/no-explicit-any */
import fs from 'fs';
import path from 'path';
import { API_PREFIX, BASE_URL, REQUESTS_FILE } from './config';

export interface ApiResponse<T = any> {
  status: number;
  headers: Headers;
  /** The parsed JSON body, or undefined when the body is not JSON. */
  body: T;
  text: string;
}

export interface RequestOptions {
  body?: unknown;
  headers?: Record<string, string>;
  /** Send the path as is, without the /api/v1 prefix (health and ops routes). */
  root?: boolean;
}

export interface ClientOptions {
  /** Default: BASE_URL (lib/config.ts). */
  baseUrl?: string;
  /** Log each request for the endpoint report (default true); the gateway suite doesn't. */
  record?: boolean;
}

/** What the endpoint report (lib/endpoint-report.ts) reads back for each request. */
export interface RecordedRequest {
  method: string;
  path: string;
  status: number;
  testPath?: string;
  testName?: string;
}

function record(entry: RecordedRequest): void {
  fs.mkdirSync(path.dirname(REQUESTS_FILE), { recursive: true });
  fs.appendFileSync(REQUESTS_FILE, `${JSON.stringify(entry)}\n`);
}

/**
 * A browser-like HTTP client for one user: it keeps the session cookies (session, session.sig) that
 * signup and signin set, and sends them back, as a browser with `withCredentials` does.
 */
export class ApiClient {
  private readonly cookies = new Map<string, string>();

  private readonly baseUrl: string;
  private readonly record: boolean;

  constructor(
    public readonly name: string = 'anonymous',
    options: ClientOptions = {}
  ) {
    this.baseUrl = (options.baseUrl ?? BASE_URL).replace(/\/+$/, '');
    this.record = options.record ?? true;
  }

  public get<T = any>(urlPath: string, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('GET', urlPath, options);
  }

  public post<T = any>(urlPath: string, body?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('POST', urlPath, { ...options, body });
  }

  public put<T = any>(urlPath: string, body?: unknown, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('PUT', urlPath, { ...options, body });
  }

  public delete<T = any>(urlPath: string, options?: RequestOptions): Promise<ApiResponse<T>> {
    return this.request<T>('DELETE', urlPath, options);
  }

  public hasSession(): boolean {
    return this.cookies.has('session');
  }

  public clearCookies(): void {
    this.cookies.clear();
  }

  public async request<T = any>(method: string, urlPath: string, options: RequestOptions = {}): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${options.root ? '' : API_PREFIX}${urlPath}`;
    const headers: Record<string, string> = { Accept: 'application/json', ...options.headers };
    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (this.cookies.size) {
      headers.Cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        redirect: 'manual'
      });
    } catch (error) {
      throw new Error(`${method} ${url} failed: ${(error as Error).message}. Is the backend running (make up)?`, { cause: error });
    }
    this.storeCookies(response.headers.getSetCookie());

    const text = await response.text();
    let body: T = undefined as T;
    try {
      body = JSON.parse(text) as T;
    } catch {
      // Not JSON (health, env, metrics and the Bull Board page answer with text or HTML).
    }

    if (this.record) {
      const state = typeof expect === 'undefined' ? undefined : expect.getState();
      record({
        method,
        path: new URL(url).pathname,
        status: response.status,
        testPath: state?.testPath,
        testName: state?.currentTestName
      });
    }
    return { status: response.status, headers: response.headers, body, text };
  }

  private storeCookies(setCookies: string[]): void {
    for (const setCookie of setCookies) {
      const [pair, ...attributes] = setCookie.split(';');
      const separator = pair.indexOf('=');
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      const expires = attributes.map((attribute) => attribute.trim()).find((attribute) => /^expires=/i.test(attribute));
      const expired = expires !== undefined && new Date(expires.slice('expires='.length)).getTime() <= Date.now();
      if (!value || expired) {
        this.cookies.delete(name);
      } else {
        this.cookies.set(name, value);
      }
    }
  }
}

/** Fails with the response in the message, which a bare status assertion would not show. */
export function expectStatus(response: ApiResponse, status: number): void {
  if (response.status !== status) {
    throw new Error(`Expected HTTP ${status}, got ${response.status}: ${response.text.slice(0, 500)}`);
  }
}
