import { describe, expect, it } from 'vitest';
import { gatewayUrlFrom } from '@/config';

describe('gatewayUrlFrom', () => {
  it('keeps a gateway URL without its trailing slashes', () => {
    expect(gatewayUrlFrom('https://gateway.example.com//')).toBe('https://gateway.example.com');
  });

  it('falls back to the local gateway when the setting is missing or empty', () => {
    expect(gatewayUrlFrom(undefined)).toBe('http://localhost:8000');
    expect(gatewayUrlFrom('  ')).toBe('http://localhost:8000');
  });
});
