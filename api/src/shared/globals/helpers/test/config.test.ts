import { Config } from '@root/config';

const REQUIRED: Record<string, string> = {
  JWT_TOKEN: 'jwt-secret',
  SECRET_KEY_ONE: 'one',
  SECRET_KEY_TWO: 'two',
  REDIS_HOST: 'redis://localhost:6379',
  CLIENT_URL: 'http://localhost:3010'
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

  describe('Redis databases', () => {
    it('should put the cache in database 1 and the queues in database 2 by default', () => {
      delete process.env.REDIS_CACHE_DB;
      delete process.env.REDIS_QUEUE_DB;
      const config = new Config();
      expect(config.REDIS_CACHE_DB).toEqual(1);
      expect(config.REDIS_QUEUE_DB).toEqual(2);
      expect(config.redisUrl(config.REDIS_CACHE_DB)).toEqual('redis://localhost:6379/1');
    });

    it('should keep the login and options in the database URL', () => {
      process.env.REDIS_HOST = 'rediss://admin:p%40ss@redis:6380/?family=6';
      expect(new Config().redisUrl(2)).toEqual('rediss://admin:p%40ss@redis:6380/2?family=6');
    });

    it('should allow both on database 0, for hosts without other databases', () => {
      process.env.REDIS_CACHE_DB = '0';
      process.env.REDIS_QUEUE_DB = '0';
      const config = new Config();
      expect(() => config.validateConfig()).not.toThrow();
      expect(config.REDIS_CACHE_DB).toEqual(0);
    });

    it.each(['16', '-1', '1.5', 'one'])('should refuse REDIS_QUEUE_DB=%s', (value: string) => {
      process.env.REDIS_QUEUE_DB = value;
      expect(() => new Config().validateConfig()).toThrow('REDIS_QUEUE_DB must be a whole number from 0 to 15');
    });

    it('should refuse a REDIS_HOST that names a database', () => {
      process.env.REDIS_HOST = 'redis://localhost:6379/3';
      expect(() => new Config().validateConfig()).toThrow('REDIS_HOST must not name a database (/3)');
    });

    it('should refuse a REDIS_HOST that is not a URL', () => {
      process.env.REDIS_HOST = 'localhost:6379';
      const config = new Config();
      expect(config.redisUrl(1)).toEqual('localhost:6379');
      expect(() => config.validateConfig()).toThrow('REDIS_HOST must be a URL');
    });
  });
});
