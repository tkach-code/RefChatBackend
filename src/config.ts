import dotenv from 'dotenv';
import bunyan from 'bunyan';

dotenv.config({});

class Config {
  public DATABASE_URL: string | undefined;
  public JWT_TOKEN: string | undefined;
  public NODE_ENV: string | undefined;
  public SECRET_KEY_ONE: string | undefined;
  public SECRET_KEY_TWO: string | undefined;
  public CLIENT_URL: string | undefined;
  public REDIS_HOST: string | undefined;
  public OPENINARY_URL: string | undefined;
  public OPENINARY_PUBLIC_URL: string | undefined;
  public OPENINARY_API_KEY: string | undefined;
  public SENDER_EMAIL: string | undefined;
  public SMTP_HOST: string | undefined;
  public SMTP_PORT: number | undefined;
  public EC2_URL: string | undefined;

  private readonly DEFAULT_DATABASE_URL = 'mongodb://localhost:27017/chat-backend';

  constructor() {
    this.DATABASE_URL = process.env.DATABASE_URL || this.DEFAULT_DATABASE_URL;
    this.JWT_TOKEN = process.env.JWT_TOKEN || '1234';
    this.NODE_ENV = process.env.NODE_ENV || '';
    this.SECRET_KEY_ONE = process.env.SECRET_KEY_ONE || '';
    this.SECRET_KEY_TWO = process.env.SECRET_KEY_TWO || '';
    this.CLIENT_URL = process.env.CLIENT_URL || '';
    this.REDIS_HOST = process.env.REDIS_HOST || '';
    // Openinary API used for uploads; the public URL is what clients load media from.
    this.OPENINARY_URL = (process.env.OPENINARY_URL || 'http://localhost:4000').replace(/\/+$/, '');
    this.OPENINARY_PUBLIC_URL = (process.env.OPENINARY_PUBLIC_URL || this.OPENINARY_URL).replace(/\/+$/, '');
    this.OPENINARY_API_KEY = process.env.OPENINARY_API_KEY || '';
    this.SENDER_EMAIL = process.env.SENDER_EMAIL || 'no-reply@refchat.local';
    this.SMTP_HOST = process.env.SMTP_HOST || 'localhost';
    this.SMTP_PORT = parseInt(process.env.SMTP_PORT || '1025', 10);
    this.EC2_URL = process.env.EC2_URL || '';
  }

  public createLogger(name: string): bunyan {
    return bunyan.createLogger({ name, level: 'debug' });
  }

  public validateConfig(): void {
    for (const [key, value] of Object.entries(this)) {
      if (value === undefined) {
        throw new Error(`Configuration ${key} is undefined.`);
      }
    }
  }
}

export const config: Config = new Config();
