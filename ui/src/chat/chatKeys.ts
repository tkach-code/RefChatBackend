export const CONVERSATIONS_KEY = ['conversations'] as const;
/** The messages with one person, by their user id. */
export const messagesKey = (userId: string) => ['messages', `${userId}`] as const;
/** Open chat windows that include the current user (from the `add chat users` / `remove chat users` events). */
export const CHAT_WINDOWS_KEY = ['chatWindows'] as const;

export const chatPath = (username: string) => `/chat/${encodeURIComponent(username)}`;
