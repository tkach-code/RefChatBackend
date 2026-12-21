import { describe, expect, it } from 'vitest';
import { config, gatewayUrlFrom, mediaUrl } from '@/config';

describe('gatewayUrlFrom', () => {
  it('keeps a gateway URL without its trailing slashes', () => {
    expect(gatewayUrlFrom('https://gateway.example.com//')).toBe('https://gateway.example.com');
  });

  it('falls back to the local gateway when the setting is missing or empty', () => {
    expect(gatewayUrlFrom(undefined)).toBe('http://localhost:3014');
    expect(gatewayUrlFrom('  ')).toBe('http://localhost:3014');
  });
});

describe('mediaUrl', () => {
  it('points at the gateway’s media route, with the version as a cache key', () => {
    expect(mediaUrl('posts/a b.png', '17')).toBe(`${config.gatewayUrl}/media/t/posts/a%20b.png?v=17`);
    expect(mediaUrl('posts/x.mp4')).toBe(`${config.gatewayUrl}/media/t/posts/x.mp4`);
  });
});
