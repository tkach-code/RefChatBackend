import { IPostDocument } from '@post/interfaces/post.interface';
import { socketIOPostObject } from '@socket/post';
import { Audience, emitOutsideAudience, emitToAudience, postAudience } from '@global/helpers/visibility';

// Post socket events go only to the users who may see the post (visibility.ts).

export async function emitPostAdded(post: IPostDocument): Promise<void> {
  const audience: Audience = await postAudience({ userId: `${post.userId}`, privacy: `${post.privacy}` });
  emitToAudience(socketIOPostObject, audience, 'add post', post);
}

// An update can make a post visible to fewer users: everyone else gets 'delete post', so their
// clients drop it (a user who never had it ignores the event).
export async function emitPostUpdated(post: IPostDocument): Promise<void> {
  const audience: Audience = await postAudience({ userId: `${post.userId}`, privacy: `${post.privacy}` });
  emitToAudience(socketIOPostObject, audience, 'update post', post, 'posts');
  emitOutsideAudience(socketIOPostObject, audience, 'delete post', `${post._id}`);
}
