import type { Socket } from 'socket.io-client';

/** A stand-in for the Socket.IO client: components subscribe with on/off; tests send server events. */
export class FakeSocket {
  private readonly listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  readonly sent: { event: string; args: unknown[] }[] = [];

  on(event: string, listener: (...args: unknown[]) => void): this {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
    return this;
  }

  off(event: string, listener: (...args: unknown[]) => void): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  /** What the client sends to the server. */
  emit(event: string, ...args: unknown[]): this {
    this.sent.push({ event, args });
    return this;
  }

  /** An event from the server to this client. */
  receive(event: string, ...args: unknown[]): void {
    this.listeners.get(event)?.forEach((listener) => listener(...args));
  }

  asSocket(): Socket {
    return this as unknown as Socket;
  }
}
