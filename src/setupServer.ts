import { Application, json, urlencoded, Response, Request, NextFunction, RequestHandler } from 'express';
import http from 'http';
import cors from 'cors';
import helmet from 'helmet';
import hpp from 'hpp';
import compression from 'compression';
import cookieSession from 'cookie-session';
import HTTP_STATUS from 'http-status-codes';
import { Server } from 'socket.io';
import { createClient } from 'redis';
import { createAdapter } from '@socket.io/redis-adapter';
import Logger from 'bunyan';
import { config } from '@root/config';
import applicationRoutes from '@root/routes';
import { CustomError } from '@global/helpers/error-handler';
import { OPS_PATHS, opsAuth } from '@global/helpers/ops-auth';
import { METRICS_PATH, metricsHandler, metricsMiddleware } from '@global/helpers/metrics';
import { SocketIOPostHandler } from '@socket/post';
import { SocketIOFollowerHandler } from '@socket/follower';
import { SocketIOUserHandler } from '@socket/user';
import { SocketIONotificationHandler } from '@socket/notification';
import { SocketIOImageHandler } from '@socket/image';
import { SocketIOChatHandler } from '@socket/chat';
import { socketAuth } from '@socket/auth';
import { parseQueryString } from '@global/helpers/query-parser';
import { requestId } from '@global/helpers/request-id';

const SERVER_PORT = 5000;
const log: Logger = config.createLogger('server');

export class ChatServer {
  private app: Application;
  // Shared by Express and the Socket.IO handshake, so sockets can read the JWT from the same cookie.
  private readonly sessionMiddleware: RequestHandler = cookieSession({
    name: 'session',
    keys: [config.SECRET_KEY_ONE!, config.SECRET_KEY_TWO!],
    maxAge: 24 * 7 * 3600000,
    // Cross-site cookies (client on another domain) need SameSite=None, which browsers accept only with
    // Secure. Local development runs over HTTP on localhost, which is same-site, so Lax works there.
    secure: config.NODE_ENV !== 'development',
    sameSite: config.NODE_ENV === 'development' ? 'lax' : 'none'
  });

  constructor(app: Application) {
    this.app = app;
  }

  public start(): void {
    this.securityMiddleware(this.app);
    this.standardMiddleware(this.app);
    this.opsMiddleware(this.app);
    // Before the routes, so it sees every request; after opsMiddleware, which guards its page.
    this.apiMonitoring(this.app);
    this.routesMiddleware(this.app);
    this.globalErrorHandler(this.app);
    this.startServer(this.app);
  }

  private securityMiddleware(app: Application): void {
    // One hop: the Kong gateway (doc/13-api-gateway.md), so req.ip is the client it saw.
    app.set('trust proxy', 1);
    // Repeated query parameters keep their last value (hpp can't do this in Express 5: see query-parser.ts).
    app.set('query parser', parseQueryString);
    app.use(requestId);
    app.use(this.sessionMiddleware);
    app.use(helmet());
    app.use(
      cors({
        origin: config.CLIENT_URL,
        credentials: true,
        optionsSuccessStatus: 200,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
      })
    );
  }

  private standardMiddleware(app: Application): void {
    app.use(compression());
    app.use(json({ limit: '50mb' }));
    app.use(urlencoded({ extended: true, limit: '50mb' }));
    // After the body parsers, or req.body is not there yet. Repeated urlencoded body fields keep their
    // last value; the query string is handled by the query parser.
    app.use(hpp({ checkQuery: false }));
  }

  private opsMiddleware(app: Application): void {
    app.use(OPS_PATHS, opsAuth);
  }

  private routesMiddleware(app: Application): void {
    applicationRoutes(app);
  }

  private apiMonitoring(app: Application): void {
    app.get(METRICS_PATH, metricsHandler);
    app.use(metricsMiddleware);
  }

  private globalErrorHandler(app: Application): void {
    app.use((req: Request, res: Response) => {
      res.status(HTTP_STATUS.NOT_FOUND).json({ message: `${req.originalUrl} not found` });
    });

    app.use((error: Error & { status?: number; expose?: boolean }, _req: Request, res: Response, next: NextFunction) => {
      log.child({ requestId: res.locals.requestId }).error(error);
      if (res.headersSent) {
        return next(error);
      }
      if (error instanceof CustomError) {
        return res.status(error.statusCode).json(error.serializeErrors());
      }
      // Client errors raised by middleware (e.g. malformed JSON from body-parser) carry their own status and a safe message.
      if (error.expose && error.status && error.status >= 400 && error.status < 500) {
        return res.status(error.status).json({ message: error.message, status: 'error', statusCode: error.status });
      }
      const statusCode = HTTP_STATUS.INTERNAL_SERVER_ERROR;
      res.status(statusCode).json({ message: 'Internal server error', status: 'error', statusCode });
    });
  }

  private async startServer(app: Application): Promise<void> {
    if (!config.JWT_TOKEN) {
      throw new Error('JWT_TOKEN must be provided');
    }
    try {
      const httpServer: http.Server = new http.Server(app);
      const socketIO: Server = await this.createSocketIO(httpServer);
      this.startHttpServer(httpServer);
      this.socketIOConnections(socketIO);
    } catch (error) {
      log.error(error);
    }
  }

  private async createSocketIO(httpServer: http.Server): Promise<Server> {
    const io: Server = new Server(httpServer, {
      cors: {
        origin: config.CLIENT_URL,
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
      }
    });
    // Parse the session cookie on the handshake request only (later polling requests carry a sid).
    const sessionMiddleware = this.sessionMiddleware;
    io.engine.use((req: Request & { _query?: { sid?: string } }, res: Response, next: NextFunction) =>
      req._query?.sid === undefined ? sessionMiddleware(req, res, next) : next()
    );
    io.use(socketAuth);
    const pubClient = createClient({ url: config.REDIS_HOST });
    const subClient = pubClient.duplicate();
    await Promise.all([pubClient.connect(), subClient.connect()]);
    io.adapter(createAdapter(pubClient, subClient));
    return io;
  }

  private startHttpServer(httpServer: http.Server): void {
    log.info(`Worker with process id of ${process.pid} has started...`);
    log.info(`Server has started with process ${process.pid}`);
    httpServer.listen(SERVER_PORT, () => {
      log.info(`Server running on port ${SERVER_PORT}`);
    });
  }

  private socketIOConnections(io: Server): void {
    const postSocketHandler: SocketIOPostHandler = new SocketIOPostHandler(io);
    const followerSocketHandler: SocketIOFollowerHandler = new SocketIOFollowerHandler(io);
    const userSocketHandler: SocketIOUserHandler = new SocketIOUserHandler(io);
    const chatSocketHandler: SocketIOChatHandler = new SocketIOChatHandler(io);
    const notificationSocketHandler: SocketIONotificationHandler = new SocketIONotificationHandler();
    const imageSocketHandler: SocketIOImageHandler = new SocketIOImageHandler();

    postSocketHandler.listen();
    followerSocketHandler.listen();
    userSocketHandler.listen();
    chatSocketHandler.listen();
    notificationSocketHandler.listen(io);
    imageSocketHandler.listen(io);
  }
}
