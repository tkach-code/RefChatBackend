import querystring from 'node:querystring';

/**
 * Express `query parser`: Express 5's default ('simple', node:querystring) with HTTP parameter
 * pollution handled the way hpp does it: a parameter given more than once keeps its last value, so
 * `req.query` values are always strings.
 *
 * This replaces hpp for the query string. In Express 5 `req.query` is a getter that parses the URL
 * on every read, so hpp's rewrite of the parsed object is lost on the next read. hpp still checks
 * urlencoded bodies (see setupServer.ts).
 */
export function parseQueryString(query: string): Record<string, string> {
  const parsed = querystring.parse(query);
  // No prototype, like Express's default: a `__proto__` parameter stays an ordinary key.
  const result: Record<string, string> = Object.create(null);
  for (const [key, value] of Object.entries(parsed)) {
    result[key] = Array.isArray(value) ? value[value.length - 1] : (value ?? '');
  }
  return result;
}
