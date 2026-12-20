import { IncomingMessage } from 'http';
import { Socket } from 'socket.io';
import { JwtHelper } from '@global/helpers/jwt';
import { AuthPayload } from '@auth/interfaces/auth.interface';

type SessionRequest = IncomingMessage & { session?: { jwt?: string } | null };

// The room every socket of a user joins; server events meant for one user go here.
export const userRoom = (userId: string): string => `user:${userId}`;

// The authenticated user of a socket, set by socketAuth.
export const socketUser = (socket: Socket): AuthPayload => socket.data.user as AuthPayload;

// Handshake auth: the JWT comes from the session cookie (as for HTTP), or from `auth: { token }` in the client options.
export async function socketAuth(socket: Socket, next: (error?: Error) => void): Promise<void> {
  const token: unknown = socket.handshake.auth?.token || (socket.request as SessionRequest).session?.jwt;
  if (typeof token !== 'string' || !token) {
    return next(new Error('Not authorized: no token'));
  }
  try {
    socket.data.user = await JwtHelper.verify(token);
    next();
  } catch {
    next(new Error('Not authorized: invalid token'));
  }
}
