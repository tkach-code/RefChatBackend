import dotenv from 'dotenv';
import bunyan from 'bunyan';

dotenv.config({ quiet: true });

// Settings with no safe default: the server refuses to start without them.
const REQUIRED_KEYS = ['JWT_TOKEN', 'SECRET_KEY_ONE', 'SECRET_KEY_TWO', 'REDIS_HOST', 'CLIENT_URL'] as const;

// Redis databases: 0 holds only the README hash (redis-readme.ts), the cache and the queues get their own.
// Redis Cluster and some managed services have only database 0: set both to 0 there (the queues' bullmq:
// key prefix keeps them apart from the cache).
export const REDIS_INFO_DB = 0;
const DEFAULT_REDIS_CACHE_DB = 1;
const DEFAULT_REDIS_QUEUE_DB = 2;
const REDIS_MAX_DB = 15; // Redis's default `databases 16`

export class Config {
  public DATABASE_URL: string | undefined;
  public JWT_TOKEN: string | undefined;
  public NODE_ENV: string | undefined;
  public SECRET_KEY_ONE: string | undefined;
  public SECRET_KEY_TWO: string | undefined;
  public CLIENT_URL: string | undefined;
  public REDIS_HOST: string | undefined;
  public REDIS_CACHE_DB: number;
  public REDIS_QUEUE_DB: number;
  public OPENINARY_URL: string | undefined;
  public OPENINARY_PUBLIC_URL: string | undefined;
  public OPENINARY_API_KEY: string | undefined;
  public SENDER_EMAIL: string | undefined;
  public SMTP_HOST: string | undefined;
  public SMTP_PORT: number | undefined;
  public OPS_USERNAME: string | undefined;
  public OPS_PASSWORD: string | undefined;
  public RUN_WORKERS: boolean;
  public REDIS_PERSISTENCE_CHECK: 'require' | 'warn';

  private readonly DEFAULT_DATABASE_URL = 'mongodb://admin:YH2xFchzgufv@localhost:27017/chat-backend?authSource=admin';

  constructor() {
    this.DATABASE_URL = process.env.DATABASE_URL || this.DEFAULT_DATABASE_URL;
    this.JWT_TOKEN = process.env.JWT_TOKEN || '';
    this.NODE_ENV = process.env.NODE_ENV || '';
    this.SECRET_KEY_ONE = process.env.SECRET_KEY_ONE || '';
    this.SECRET_KEY_TWO = process.env.SECRET_KEY_TWO || '';
    this.CLIENT_URL = process.env.CLIENT_URL || '';
    // The Redis server, without a database: REDIS_CACHE_DB and REDIS_QUEUE_DB pick the databases.
    this.REDIS_HOST = process.env.REDIS_HOST || '';
    this.REDIS_CACHE_DB = Number(process.env.REDIS_CACHE_DB || DEFAULT_REDIS_CACHE_DB);
    this.REDIS_QUEUE_DB = Number(process.env.REDIS_QUEUE_DB || DEFAULT_REDIS_QUEUE_DB);
    // Openinary API used for uploads (the full image serves it under /api); the public URL is what
    // clients load media from: /t/ sits at the server's root, so the default drops the /api.
    this.OPENINARY_URL = (process.env.OPENINARY_URL || 'http://localhost:3012/api').replace(/\/+$/, '');
    this.OPENINARY_PUBLIC_URL = (process.env.OPENINARY_PUBLIC_URL || this.OPENINARY_URL.replace(/\/api$/, '')).replace(/\/+$/, '');
    this.OPENINARY_API_KEY = process.env.OPENINARY_API_KEY || '';
    this.SENDER_EMAIL = process.env.SENDER_EMAIL || 'no-reply@refchat.local';
    this.SMTP_HOST = process.env.SMTP_HOST || 'localhost';
    this.SMTP_PORT = parseInt(process.env.SMTP_PORT || '1025', 10);
    // Basic auth for /queues, /metrics and /env. Without a password they are open only in development.
    this.OPS_USERNAME = process.env.OPS_USERNAME || 'admin';
    this.OPS_PASSWORD = process.env.OPS_PASSWORD || '';
    // Whether the API process also runs the BullMQ workers. Set to false when they run in their own
    // process (src/worker.ts, `npm run start:worker`); the API then only enqueues jobs.
    this.RUN_WORKERS = process.env.RUN_WORKERS !== 'false';
    // Redis holds queued jobs that are not in Mongo yet, so it must persist its data (redis-persistence.ts).
    // 'require' (the default outside development) refuses to start without it; 'warn' only logs, for a
    // host that persists Redis in a way the server can't see (CONFIG disabled).
    const persistenceCheck: string = process.env.REDIS_PERSISTENCE_CHECK || (this.NODE_ENV === 'development' ? 'warn' : 'require');
    this.REDIS_PERSISTENCE_CHECK = persistenceCheck === 'warn' ? 'warn' : 'require';
  }

  public createLogger(name: string): bunyan {
    return bunyan.createLogger({ name, level: 'debug' });
  }

  /**
   * REDIS_HOST with database `db` set in its path, the form both node-redis and ioredis read. Returns
   * REDIS_HOST unchanged when it is not a redis:// URL, so that importing a module never throws:
   * validateConfig reports it.
   */
  public redisUrl(db: number): string {
    const url: URL | null = this.redisHostUrl();
    if (!url) {
      return this.REDIS_HOST || '';
    }
    url.pathname = `/${db}`;
    return url.toString();
  }

  private redisHostUrl(): URL | null {
    try {
      const url: URL = new URL(this.REDIS_HOST || '');
      return url.protocol === 'redis:' || url.protocol === 'rediss:' ? url : null;
    } catch {
      return null;
    }
  }

  public validateConfig(): void {
    const missing: string[] = REQUIRED_KEYS.filter((key) => !this[key]);
    if (missing.length) {
      throw new Error(`Missing required configuration: ${missing.join(', ')}. Set them in .env.`);
    }
    this.validateRedis();
  }

  private validateRedis(): void {
    const url: URL | null = this.redisHostUrl();
    if (!url) {
      throw new Error('REDIS_HOST must be a URL such as redis://[user:password@]host:6379.');
    }
    if (url.pathname !== '' && url.pathname !== '/') {
      throw new Error(`REDIS_HOST must not name a database (${url.pathname}): set REDIS_CACHE_DB and REDIS_QUEUE_DB instead.`);
    }
    for (const key of ['REDIS_CACHE_DB', 'REDIS_QUEUE_DB'] as const) {
      const db: number = this[key];
      if (!Number.isInteger(db) || db < 0 || db > REDIS_MAX_DB) {
        throw new Error(`${key} must be a whole number from 0 to ${REDIS_MAX_DB}, not ${process.env[key]}.`);
      }
    }
  }
}

export const config: Config = new Config();
