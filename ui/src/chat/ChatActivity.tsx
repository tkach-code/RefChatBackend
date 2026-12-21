import { useQueryClient } from '@tanstack/react-query';
import type { ChatMessage, ChatWindow } from '@/api/types';
import { useSocketEvent } from '@/realtime/realtimeContext';
import { useCurrentUser } from '@/session/sessionContext';
import { CHAT_WINDOWS_KEY, CONVERSATIONS_KEY, messagesKey } from './chatKeys';
import { otherParty } from './chatCache';
import { applyConversation, applyMessage } from './useChat';

/**
 * Keeps chat current from the live events, which go to the two people of a conversation only
 * (doc/06-realtime-sockets.md): new, deleted and reacted-to messages, read state, the conversation
 * list, and which conversations are open.
 */
export function ChatActivity() {
  const queryClient = useQueryClient();
  const me = useCurrentUser();
  const valid = (message: ChatMessage | null | undefined): message is ChatMessage => !!message?._id;

  useSocketEvent('message received', (message: ChatMessage) => valid(message) && applyMessage(queryClient, message, me._id));
  // After a deletion this is the deleted message, which stays a conversation's last only if it was.
  useSocketEvent('chat list', (message: ChatMessage) => valid(message) && applyConversation(queryClient, message));
  useSocketEvent(
    'message deleted',
    (message: ChatMessage) => valid(message) && applyMessage(queryClient, message, me._id, { conversation: false })
  );
  useSocketEvent(
    'message reaction',
    (message: ChatMessage) => valid(message) && applyMessage(queryClient, message, me._id, { conversation: false })
  );
  // The event carries the conversation's last message, not which ones were read: reload the thread.
  useSocketEvent('message read', (message: ChatMessage) => {
    if (valid(message)) {
      void queryClient.invalidateQueries({ queryKey: messagesKey(otherParty(message, me._id)._id) });
    }
  });
  const setWindows = (pairs: ChatWindow[]) => queryClient.setQueryData(CHAT_WINDOWS_KEY, Array.isArray(pairs) ? pairs : []);
  useSocketEvent('add chat users', setWindows);
  useSocketEvent('remove chat users', setWindows);
  // A block made in another tab: the conversation list and threads change.
  const reload = () => {
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    void queryClient.invalidateQueries({ queryKey: ['messages'] });
  };
  useSocketEvent('blocked user id', reload);
  useSocketEvent('unblocked user id', reload);
  return null;
}
