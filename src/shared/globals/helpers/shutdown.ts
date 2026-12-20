import Logger from 'bunyan';

const SHUTDOWN_TIMEOUT_MS = 10000;

/**
 * Exits on SIGTERM, SIGINT, an uncaught exception or an unhandled rejection, after running cleanup
 * (closing queues and connections), but no later than SHUTDOWN_TIMEOUT_MS. Used by the API
 * (app.ts) and the worker process (worker.ts); pm2 restarts the process after a crash. Returns the
 * shutdown, for a process that decides to stop itself (it runs the same cleanup on every platform,
 * where a signal to itself would end a Windows process at once).
 */
export function handleShutdown(log: Logger, cleanup: () => Promise<void>): (exitCode: number) => void {
  let shuttingDown = false;

  const shutDown = (exitCode: number): void => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, SHUTDOWN_TIMEOUT_MS).unref());
    Promise.race([cleanup(), timeout])
      .then(() => {
        log.info('Shutdown complete');
        process.exit(exitCode);
      })
      .catch((error) => {
        log.error(`Error during shutdown: ${error}`);
        process.exit(1);
      });
  };

  process.on('uncaughtException', (error: Error) => {
    log.error(`There was an uncaught error: ${error}`);
    shutDown(1);
  });

  process.on('unhandledRejection', (reason: unknown) => {
    log.error(`Unhandled rejection at promise: ${reason}`);
    shutDown(2);
  });

  process.on('SIGTERM', () => {
    log.error('Caught SIGTERM');
    shutDown(2);
  });

  process.on('SIGINT', () => {
    log.error('Caught SIGINT');
    shutDown(2);
  });

  process.on('exit', () => {
    log.error('Exiting');
  });

  return shutDown;
}
