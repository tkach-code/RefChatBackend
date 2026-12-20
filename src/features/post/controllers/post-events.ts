import { IPostDocument } from '@post/interfaces/post.interface';
import { socketIOPostObject } from '@socket/post';
import { userRoom } from '@socket/auth';
import {
  Audience,
  audienceWithout,
  emitOutsideAudience,
  emitToAudience,
  getViewer,
  onlineViewersInBlocks,
  postAudience,
  withVisibleCounts
} from '@global/helpers/visibility';

// Post socket events go only to the users who may see the post (visibility.ts).

export async function emitPostAdded(post: IPostDocument): Promise<void> {
  const audience: Audience = await postAudience({ userId: `${post.userId}`, privacy: `${post.privacy}` });
  emitToAudience(socketIOPostObject, audience, 'add post', post);
}

// An update can make a post visible to fewer users: everyone else gets 'delete post', so their
// clients drop it (a user who never had it ignores the event).
// The stored commentsCount and reactions include every user, so a viewer who hides someone gets a copy
// with their own counts, as the feed gives them (withVisibleCounts); everyone else gets the post as is.
export async function emitPostUpdated(post: IPostDocument): Promise<void> {
  const audience: Audience = await postAudience({ userId: `${post.userId}`, privacy: `${post.privacy}` });
  const ownCounts: string[] = await onlineViewersInBlocks(audience);
  emitToAudience(socketIOPostObject, audienceWithout(audience, ownCounts), 'update post', post, 'posts');
  await Promise.all(
    ownCounts.map(async (userId) => {
      const [visible] = await withVisibleCounts(await getViewer(userId), [post]);
      socketIOPostObject.to(userRoom(userId)).emit('update post', visible, 'posts');
    })
  );
  emitOutsideAudience(socketIOPostObject, audience, 'delete post', `${post._id}`);
}
