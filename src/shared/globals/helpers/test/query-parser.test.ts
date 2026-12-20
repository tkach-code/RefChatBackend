import { parseQueryString } from '@global/helpers/query-parser';

describe('parseQueryString', () => {
  it('should keep the last value of a repeated parameter', () => {
    expect(parseQueryString('page=1&page=2&page=3&q=a')).toEqual({ page: '3', q: 'a' });
  });

  it('should parse like Express 5 default otherwise', () => {
    expect(parseQueryString('a=1&b=&c&d=x%20y')).toEqual({ a: '1', b: '', c: '', d: 'x y' });
  });

  it('should keep a __proto__ parameter as an ordinary key', () => {
    const query = parseQueryString('__proto__=x&a=1');
    expect(Object.getPrototypeOf(query)).toBeNull();
    expect(query['__proto__']).toEqual('x');
    expect(query.a).toEqual('1');
  });
});
