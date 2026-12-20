import { Server } from 'socket.io';
import { userRoom } from '@socket/auth';

export let socketIOChatObject: Server;

// Chat events go only to the two people in the conversation.
export const chatRooms = (senderId: string, receiverId: string): string[] => [userRoom(`${senderId}`), userRoom(`${receiverId}`)];

export class SocketIOChatHandler {
  private io: Server;

  constructor(io: Server) {
    this.io = io;
    socketIOChatObject = io;
  }

  // Delivery uses the user:<id> rooms every socket joins on connect, so there are no client → server chat events.
  public listen(): void {}
}
