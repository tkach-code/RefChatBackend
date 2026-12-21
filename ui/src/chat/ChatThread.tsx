import { useEffect, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { markRead, setChatOpen } from '@/api/chat';
import type { ChatMessage, PublicUser } from '@/api/types';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { usePageVisible } from '@/hooks/usePageVisible';
import { profilePath } from '@/people/peopleKeys';
import { PresenceAvatar } from '@/people/PersonRow';
import { useOnline, usePerson } from '@/people/usePeople';
import { useCurrentUser } from '@/session/sessionContext';
import { byDay, hasOpen, isUnreadBy, lastReadId, otherParty } from './chatCache';
import { CONVERSATIONS_KEY, messagesKey } from './chatKeys';
import { ChatComposer } from './ChatComposer';
import { ChatMessageItem } from './ChatMessageItem';
import { useChatWindows, useConversations, useMessages } from './useChat';
import styles from './Chat.module.css';

/** /chat/:username: the person by name, then the conversation with them. */
export function ChatThreadPage() {
  const { username = '' } = useParams();
  const me = useCurrentUser();
  const person = usePerson(username);
  if (person.isPending) {
    return <LoadingState label="Loading the conversation" />;
  }
  // Missing, or across a block (the API answers 404 for both): never say which.
  if (person.notFound) {
    return <CantMessage />;
  }
  if (person.error || !person.user) {
    return <ErrorState error={person.error} onRetry={person.retry} />;
  }
  if (person.user._id === me._id) {
    return <EmptyState title="This is you" message="Choose someone else to write to." action={<BackToList />} />;
  }
  return <ChatThread key={person.user._id} person={person.user} />;
}

/** What chat shows across a block (the API's 403) or for someone who isn't there: never the reason. */
function CantMessage() {
  return <EmptyState title="You can’t message this person" action={<BackToList />} />;
}

function BackToList() {
  return (
    <Link className={styles.textLink} to="/chat">
      All conversations
    </Link>
  );
}

function ChatThread({ person }: { person: PublicUser }) {
  const me = useCurrentUser();
  const headingId = useId();
  const visible = usePageVisible();
  const online = useOnline().has(person._id);
  const messages = useMessages(person._id);
  const conversations = useConversations();
  const partnerHasOpen = hasOpen(useChatWindows(), person.username, me.username);
  const [startedId, setStartedId] = useState('');
  useDocumentTitle(`Chat with ${person.username}`);
  useOpenWindow(me.username, person.username, visible);
  useMarkRead(person._id, me._id, messages.data, visible);

  const blocked = messages.isError && (messages.error as { status?: number }).status === 403;
  const conversationId =
    messages.data?.[0]?.conversationId ??
    conversations.data?.find((item) => otherParty(item, me._id)._id === person._id)?.conversationId ??
    startedId;

  let body;
  if (messages.isPending) {
    body = <LoadingState label="Loading messages" />;
  } else if (blocked) {
    body = <CantMessage />;
  } else if (messages.isError) {
    body = <ErrorState error={messages.error} onRetry={() => void messages.refetch()} />;
  } else {
    body = <MessageLog person={person} messages={messages.data} />;
  }

  return (
    <section className={styles.thread} aria-labelledby={headingId}>
      <header className={styles.threadHeader}>
        <Link className={styles.back} to="/chat">
          All conversations
        </Link>
        <PresenceAvatar person={person} online={online} />
        <div className={styles.threadTitle}>
          <h2 id={headingId}>
            <Link to={profilePath(person.username)}>{person.username}</Link>
          </h2>
          <p className={styles.status}>{online ? 'Online' : 'Offline'}</p>
        </div>
      </header>
      {body}
      {!blocked && !messages.isPending && (
        <ChatComposer person={person} conversationId={`${conversationId ?? ''}`} partnerHasOpen={partnerHasOpen} onStarted={setStartedId} />
      )}
    </section>
  );
}

function MessageLog({ person, messages }: { person: PublicUser; messages: ChatMessage[] }) {
  const me = useCurrentUser();
  const endRef = useRef<HTMLDivElement>(null);
  const readId = lastReadId(messages, me._id);
  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: 'end' });
  }, [messages.length]);
  if (!messages.length) {
    return <p className={styles.emptyThread}>No messages yet. Say hello to {person.username}.</p>;
  }
  return (
    <div className={styles.log} role="log" aria-label={`Messages with ${person.username}`}>
      {byDay(messages).map((group) => (
        <section key={group.day} className={styles.day}>
          <h3 className={styles.dayRule}>
            <time dateTime={group.day}>{dayLabel(group.day)}</time>
          </h3>
          <ol className={styles.messages}>
            {group.messages.map((message, at) => (
              <ChatMessageItem
                key={message._id}
                message={message}
                continued={continues(group.messages[at - 1], message)}
                read={message._id === readId}
              />
            ))}
          </ol>
        </section>
      ))}
      <div ref={endRef} />
    </div>
  );
}

/** A message by the same person within five minutes of the one before goes without its name and time. */
const continues = (previous: ChatMessage | undefined, message: ChatMessage) =>
  !!previous &&
  `${previous.senderId}` === `${message.senderId}` &&
  new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < 5 * 60_000;

function dayLabel(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const value = new Date(year, month - 1, date);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - value.getTime()) / 86_400_000);
  if (days === 0) {
    return 'Today';
  }
  if (days === 1) {
    return 'Yesterday';
  }
  return value.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * Registers the conversation as open while the page is in front, so the other person's messages
 * count as read at once and send no email (design.md, Chat: add-chat-users / remove-chat-users).
 */
function useOpenWindow(me: string, them: string, visible: boolean): void {
  useEffect(() => {
    if (!visible) {
      return;
    }
    setChatOpen(me, them, true).catch(() => undefined);
    const close = () => void setChatOpen(me, them, false, true).catch(() => undefined);
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      close();
    };
  }, [me, them, visible]);
}

/** Marks what the other person sent as read while the conversation is in front. */
function useMarkRead(partnerId: string, myId: string, messages: ChatMessage[] | undefined, visible: boolean): void {
  const queryClient = useQueryClient();
  const marking = useRef(false);
  const fromThem = (message: ChatMessage) => `${message.senderId}` === partnerId && isUnreadBy(message, myId);
  const unread = !!messages?.some(fromThem);
  useEffect(() => {
    if (!unread || !visible || marking.current) {
      return;
    }
    marking.current = true;
    markRead(partnerId, myId)
      .then(() => {
        queryClient.setQueryData<ChatMessage[]>(messagesKey(partnerId), (list) =>
          list?.map((message) => (fromThem(message) ? { ...message, isRead: true } : message))
        );
        queryClient.setQueryData<ChatMessage[]>(CONVERSATIONS_KEY, (list) =>
          list?.map((message) => (fromThem(message) ? { ...message, isRead: true } : message))
        );
      })
      .catch(() => undefined)
      .finally(() => {
        marking.current = false;
      });
    // fromThem depends only on partnerId and myId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, visible, partnerId, myId, queryClient]);
}
