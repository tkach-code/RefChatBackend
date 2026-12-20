import { Socket } from 'socket.io';
import { JwtHelper } from '@global/helpers/jwt';
import { socketAuth, socketUser, userRoom } from '@socket/auth';

const PAYLOAD = {
  userId: '60263f14648fed5246e322d9',
  uId: '1621613119252066',
  email: 'manny@me.com',
  username: 'Manny',
  avatarColor: '#9c27b0'
};

const mockSocket = (auth: Record<string, unknown>, sessionJwt?: string): Socket =>
  ({ handshake: { auth }, request: { session: sessionJwt ? { jwt: sessionJwt } : null }, data: {} }) as unknown as Socket;

describe('socketAuth', () => {
  it('should accept a token from the handshake auth payload', async () => {
    const socket = mockSocket({ token: await JwtHelper.sign(PAYLOAD) });
    const next = jest.fn();
    await socketAuth(socket, next);
    expect(next).toHaveBeenCalledWith();
    expect(socketUser(socket).userId).toEqual(PAYLOAD.userId);
  });

  it('should accept a token from the session cookie', async () => {
    const socket = mockSocket({}, await JwtHelper.sign(PAYLOAD));
    const next = jest.fn();
    await socketAuth(socket, next);
    expect(next).toHaveBeenCalledWith();
    expect(socketUser(socket).username).toEqual(PAYLOAD.username);
  });

  it('should reject a handshake without a token', async () => {
    const socket = mockSocket({});
    const next = jest.fn();
    await socketAuth(socket, next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
    expect(socket.data.user).toBeUndefined();
  });

  it('should reject an invalid token', async () => {
    const socket = mockSocket({ token: 'not-a-jwt' });
    const next = jest.fn();
    await socketAuth(socket, next);
    expect(next).toHaveBeenCalledWith(expect.any(Error));
  });

  it('should name user rooms by user id', () => {
    expect(userRoom('abc')).toEqual('user:abc');
  });
});
