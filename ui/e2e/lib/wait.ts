import { EVENTUALLY_TIMEOUT_MS } from './config';

/** Retries `check` until it stops throwing, for effects of queue jobs outside the page. */
export async function eventually<T>(check: () => Promise<T>, timeoutMs: number = EVENTUALLY_TIMEOUT_MS): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
}
