import { useQuery, type QueryClient } from '@tanstack/react-query';
import { fetchConversations, fetchMessages } from '@/api/chat';
import type { ChatMessage, ChatWindow } from '@/api/types';
import { useCurrentUser } from '@/session/sessionContext';
import { CHAT_WINDOWS_KEY, CONVERSATIONS_KEY, messagesKey } from './chatKeys';
import { otherParty, sortConversations, unreadCount, upsertConversation, upsertMessage } from './chatCache';

/** The current user's conversations, newest first (kept current by ChatActivity). */
export function useConversations() {
  return useQuery({
    queryKey: CONVERSATIONS_KEY,
    queryFn: async ({ signal }) => sortConversations(await fetchConversations(signal))
  });
}

/** Conversations with an unread last message, for the Chat link. */
export function useUnreadChats(): number {
  const me = useCurrentUser();
  const { data } = useConversations();
  return data ? unreadCount(data, me._id) : 0;
}

export function useMessages(userId: string) {
  return useQuery({ queryKey: messagesKey(userId), queryFn: ({ signal }) => fetchMessages(userId, signal) });
}

/** Open chat windows that include the current user; filled by the live events only. */
export function useChatWindows(): ChatWindow[] {
  const { data } = useQuery<ChatWindow[]>({ queryKey: CHAT_WINDOWS_KEY, queryFn: () => [], enabled: false, staleTime: Infinity });
  return data ?? [];
}

/** Puts a new or changed message in its thread (when loaded) and in the conversation list. */
export function applyMessage(queryClient: QueryClient, message: ChatMessage, myId: string, { conversation = true } = {}): void {
  const partnerId = otherParty(message, myId)._id;
  queryClient.setQueryData<ChatMessage[]>(messagesKey(partnerId), (list) => (list ? upsertMessage(list, message) : list));
  if (conversation) {
    applyConversation(queryClient, message);
  }
}

export function applyConversation(queryClient: QueryClient, message: ChatMessage): void {
  if (queryClient.getQueryData(CONVERSATIONS_KEY)) {
    queryClient.setQueryData<ChatMessage[]>(CONVERSATIONS_KEY, (list) => upsertConversation(list ?? [], message));
  } else {
    void queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
  }
}
