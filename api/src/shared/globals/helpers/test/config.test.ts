import { Config } from '@root/config';

const REQUIRED: Record<string, string> = {
  JWT_TOKEN: 'jwt-secret',
  SECRET_KEY_ONE: 'one',
  SECRET_KEY_TWO: 'two',
  REDIS_HOST: 'redis://localhost:6379',
  CLIENT_URL: 'http://localhost:3000'
};

describe('Config', () => {
  const saved: NodeJS.ProcessEnv = process.env;

  beforeEach(() => {
    process.env = { ...saved, ...REQUIRED };
  });

  afterAll(() => {
    process.env = saved;
  });

  it('should pass when every required value is set', () => {
    expect(() => new Config().validateConfig()).not.toThrow();
  });

  it('should not fall back to a default JWT secret', () => {
    delete process.env.JWT_TOKEN;
    const config = new Config();
    expect(config.JWT_TOKEN).toEqual('');
    expect(() => config.validateConfig()).toThrow('Missing required configuration: JWT_TOKEN');
  });

  it('should list every missing value', () => {
    delete process.env.SECRET_KEY_ONE;
    delete process.env.CLIENT_URL;
    expect(() => new Config().validateConfig()).toThrow('SECRET_KEY_ONE, CLIENT_URL');
  });
});
