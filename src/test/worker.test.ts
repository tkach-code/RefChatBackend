import { readdirSync, readFileSync } from 'fs';
import path from 'path';

// worker.ts must import every queue: a queue it misses would have no worker when the API runs
// with RUN_WORKERS=false, and its jobs would wait forever.
describe('worker entry point', () => {
  it('should import every queue module', () => {
    const queuesDir = path.join(__dirname, '../shared/services/queues');
    const workerSource = readFileSync(path.join(__dirname, '../worker.ts'), 'utf8');
    const queueModules = readdirSync(queuesDir)
      .filter((file: string) => file.endsWith('.queue.ts') && file !== 'base.queue.ts')
      .map((file: string) => file.replace(/\.ts$/, ''));

    expect(queueModules.length).toBeGreaterThan(0);
    const missing = queueModules.filter((name: string) => !workerSource.includes(`import '@service/queues/${name}';`));
    expect(missing).toEqual([]);
  });
});
