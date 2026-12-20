/* eslint-disable @typescript-eslint/no-explicit-any */
import { Audience, IPostAccess, IViewer } from '@global/helpers/visibility';

// Stand-in for @global/helpers/visibility in controller tests, which have no Redis or Mongo:
//
//   jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());
//
// The rules (canSeePost, canSeeUser, withoutHiddenUsernames, the emit helpers) are the real ones. The
// lookups default to "no blocks, follows nobody, a Public post by POST_AUTHOR_ID", and withVisibleCounts
// returns the posts unchanged and onlineViewersInBlocks finds nobody; a test changes them
// with e.g. jest.mocked(getViewer).mockResolvedValueOnce(testViewer(...)).

export const POST_AUTHOR_ID = '60263f14648fed5246e322d9';

export const publicPost: IPostAccess = { userId: POST_AUTHOR_ID, privacy: 'Public' };

export function testViewer(userId: string, options: { following?: string[]; hidden?: string[]; hiddenUsernames?: string[] } = {}): IViewer {
  return {
    userId: `${userId}`,
    following: new Set(options.following ?? []),
    hidden: new Set(options.hidden ?? []),
    hiddenUsernames: new Set(options.hiddenUsernames ?? [])
  };
}

export function visibilityMock(): Record<string, unknown> {
  const actual = jest.requireActual('@global/helpers/visibility');
  const everyone: Audience = { allExcept: [] };
  return {
    ...actual,
    hiddenUserIds: jest.fn(async () => new Set<string>()),
    isBlockedBetween: jest.fn(async () => false),
    getViewer: jest.fn(async (userId: string) => testViewer(userId)),
    getPostAccess: jest.fn(async () => publicPost),
    getPostsAccess: jest.fn(async (ids: string[]) => new Map(ids.map((id) => [`${id}`, publicPost]))),
    assertCanSeePost: jest.fn(async () => publicPost),
    postAudience: jest.fn(async () => everyone),
    userAudience: jest.fn(async () => everyone),
    withVisibleCounts: jest.fn(async (_viewer: IViewer, posts: unknown[]) => posts),
    onlineViewersInBlocks: jest.fn(async () => [])
  } as any;
}
