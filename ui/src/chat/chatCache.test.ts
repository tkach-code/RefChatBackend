import { describe, expect, it } from 'vitest';
import { myMessage, testMessage } from '@/test/chat';
import { testUser } from '@/test/render';
import { byDay, excerpt, hasOpen, isDeletedFor, lastReadId, unreadCount, upsertConversation, upsertMessage } from './chatCache';

const ME = testUser._id;
const at = (iso: string) => ({ createdAt: iso });

describe('chat cache', () => {
  it('makes a message its conversation’s last, unless it is an older one', () => {
    const last = testMessage({ _id: 'm2', ...at('2026-12-21T10:00:00Z') });
    const other = testMessage({ _id: 'x', conversationId: 'c2', ...at('2026-12-20T10:00:00Z') });
    const older = testMessage({ _id: 'm1', deleteForEveryone: true, ...at('2026-12-21T09:00:00Z') });
    expect(upsertConversation([last, other], older)).toEqual([last, other]);
    const newer = testMessage({ _id: 'm3', ...at('2026-12-21T11:00:00Z') });
    expect(upsertConversation([other, last], newer)).toEqual([newer, other]);
    const changed = { ...last, isRead: true };
    expect(upsertConversation([last, other], changed)).toEqual([changed, other]);
    expect(upsertConversation([other], last)).toEqual([last, other]);
  });

  it('replaces a message by id, or adds it in time order', () => {
    const one = testMessage({ _id: 'a', ...at('2026-12-21T09:00:00Z') });
    const two = testMessage({ _id: 'b', ...at('2026-12-21T10:00:00Z') });
    expect(upsertMessage([two], one)).toEqual([one, two]);
    expect(upsertMessage([one, two], { ...one, body: 'changed' })[0].body).toBe('changed');
  });

  it('hides a message deleted for everyone, and one deleted for me only from its author', () => {
    expect(isDeletedFor(testMessage({ deleteForEveryone: true, deleteForMe: true }), ME)).toBe(true);
    expect(isDeletedFor(myMessage({ deleteForMe: true }), ME)).toBe(true);
    expect(isDeletedFor(testMessage({ deleteForMe: true }), ME)).toBe(false);
  });

  it('marks the last of my messages the other person has read', () => {
    const list = [myMessage({ _id: 'a', isRead: true }), myMessage({ _id: 'b', isRead: true }), myMessage({ _id: 'c' }), testMessage()];
    expect(lastReadId(list, ME)).toBe('b');
    expect(lastReadId([testMessage({ isRead: true })], ME)).toBeNull();
  });

  it('counts conversations whose last message is unread by me', () => {
    expect(unreadCount([testMessage(), myMessage({ conversationId: 'c2' }), testMessage({ conversationId: 'c3', isRead: true })], ME)).toBe(
      1
    );
  });

  it('groups a thread by day', () => {
    const groups = byDay([
      testMessage({ _id: 'a', createdAt: new Date(2026, 11, 20, 9).toISOString() }),
      testMessage({ _id: 'b', createdAt: new Date(2026, 11, 21, 9).toISOString() }),
      testMessage({ _id: 'c', createdAt: new Date(2026, 11, 21, 18).toISOString() })
    ]);
    expect(groups.map((group) => [group.day, group.messages.map((message) => message._id)])).toEqual([
      ['2026-12-20', ['a']],
      ['2026-12-21', ['b', 'c']]
    ]);
  });

  it('knows whether the other person has the conversation open', () => {
    expect(hasOpen([{ userOne: 'ana', userTwo: 'Mira' }], 'Ana', 'mira')).toBe(true);
    expect(hasOpen([{ userOne: 'Mira', userTwo: 'Ana' }], 'Ana', 'Mira')).toBe(false);
  });

  it('sums a message up for the conversation list', () => {
    expect(excerpt(myMessage(), ME)).toBe('You: Hi Ana');
    expect(excerpt(testMessage({ body: '', selectedImage: 'https://x/p.png' }), ME)).toBe('Photo');
    expect(excerpt(testMessage({ deleteForEveryone: true }), ME)).toBe('Message deleted');
  });
});
