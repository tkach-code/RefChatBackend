import { Link, NavLink, Outlet, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState } from '@/components/ErrorState';
import { LoadingState } from '@/components/LoadingState';
import { PageHeader } from '@/components/PageHeader';
import { PresenceAvatar } from '@/people/PersonRow';
import { rememberPerson, useOnline } from '@/people/usePeople';
import { useCurrentUser } from '@/session/sessionContext';
import { relativeTime } from '@/utils/time';
import { chatPath } from './chatKeys';
import { excerpt, isUnreadBy, otherParty } from './chatCache';
import { useConversations } from './useChat';
import styles from './Chat.module.css';

/**
 * Chat: the conversation list beside the open conversation when there is room (a container query in
 * Chat.module.css), otherwise one of the two, with a way back to the list (design.md, Chat).
 */
export function ChatLayout() {
  const { username } = useParams();
  return (
    <div className={styles.page}>
      {/* A conversation sets the tab title itself, with the person's name as they spell it. */}
      <PageHeader title="Chat" tabTitle={username ? null : undefined} />
      <div className={styles.panes} data-open={username ? 'conversation' : 'list'}>
        <div className={styles.listPane}>
          <ConversationList />
        </div>
        <div className={styles.threadPane}>
          <Outlet />
        </div>
      </div>
    </div>
  );
}

/** Beside the list when no conversation is open. */
export function ChatIndex() {
  return <EmptyState title="Choose a conversation" message="Or start one from someone’s profile with Message." />;
}

export function ConversationList() {
  const me = useCurrentUser();
  const queryClient = useQueryClient();
  const online = useOnline();
  const conversations = useConversations();
  if (conversations.isPending) {
    return <LoadingState label="Loading conversations" />;
  }
  if (conversations.isError) {
    return <ErrorState error={conversations.error} onRetry={() => void conversations.refetch()} />;
  }
  if (!conversations.data.length) {
    return (
      <EmptyState
        title="No conversations yet."
        message="Start one from someone’s profile."
        action={
          <Link className={styles.textLink} to="/people">
            Find people
          </Link>
        }
      />
    );
  }
  return (
    <nav aria-label="Conversations">
      <ul className={styles.conversations}>
        {conversations.data.map((message) => {
          const person = otherParty(message, me._id);
          const unread = isUnreadBy(message, me._id);
          const isOnline = online.has(person._id);
          return (
            <li key={`${message.conversationId}`}>
              <NavLink
                to={chatPath(person.username)}
                className={styles.conversation}
                data-unread={unread || undefined}
                onClick={() => rememberPerson(queryClient, person)}
              >
                <PresenceAvatar person={person} online={isOnline} size={36} />
                <span className={styles.conversationText}>
                  <span className={styles.conversationName}>
                    {person.username}
                    {isOnline && <span className="visually-hidden">, online</span>}
                  </span>
                  <span className="visually-hidden">,</span> <span className={styles.excerpt}>{excerpt(message, me._id)}</span>
                </span>
                <span className={styles.conversationMeta}>
                  <span className="visually-hidden">,</span> <time dateTime={message.createdAt}>{relativeTime(message.createdAt)}</time>
                  {unread && (
                    <span className={styles.unread}>
                      <span aria-hidden="true" className={styles.unreadDot} />
                      <span className="visually-hidden">, unread</span>
                    </span>
                  )}
                </span>
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
