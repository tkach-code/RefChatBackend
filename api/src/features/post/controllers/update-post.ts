import { Request, Response } from 'express';
import { PostCache } from '@service/redis/post.cache';
import HTTP_STATUS from 'http-status-codes';
import { postQueue } from '@service/queues/post.queue';
import { emitPostUpdated } from '@post/controllers/post-events';
import { joiValidation } from '@global/decorators/joi-validation.decorators';
import { postSchema, postWithImageSchema, postWithVideoSchema } from '@post/schemes/post.schemes';
import { IPostDocument } from '@post/interfaces/post.interface';
import { IMediaUploadResult, uploadImage, uploadVideo } from '@global/helpers/media-upload';
import { imageQueue } from '@service/queues/image.queue';
import { Helpers } from '@global/helpers/helpers';
import { assertPostOwner } from '@post/controllers/post-owner';

const postCache: PostCache = new PostCache();

export class Update {
  @joiValidation(postSchema)
  public async posts(req: Request, res: Response): Promise<void> {
    const { post, bgColor, feelings, privacy, gifUrl, imgVersion, imgId, profilePicture } = req.body;
    const { postId } = Helpers.params(req);
    await assertPostOwner(postId, `${req.currentUser!.userId}`);
    const updatedPost: IPostDocument = {
      post,
      bgColor,
      // Left out (or empty): the post keeps its privacy.
      privacy: privacy || undefined,
      feelings,
      gifUrl,
      profilePicture,
      imgId,
      imgVersion,
      videoId: '',
      videoVersion: ''
    } as IPostDocument;

    const postUpdated: IPostDocument = await postCache.updatePostInCache(postId, updatedPost);
    await emitPostUpdated(postUpdated);
    postQueue.addPostJob('updatePostInDB', { key: postId, value: postUpdated });
    res.status(HTTP_STATUS.OK).json({ message: 'Post updated successfully' });
  }

  @joiValidation(postWithImageSchema)
  public async postWithImage(req: Request, res: Response): Promise<void> {
    const { imgId, imgVersion } = req.body;
    await assertPostOwner(Helpers.params(req).postId, `${req.currentUser!.userId}`);
    if (imgId && imgVersion) {
      await Update.prototype.updatePost(req);
    } else {
      await Update.prototype.addImageToExistingPost(req);
    }
    res.status(HTTP_STATUS.OK).json({ message: 'Post with image updated successfully' });
  }

  @joiValidation(postWithVideoSchema)
  public async postWithVideo(req: Request, res: Response): Promise<void> {
    const { videoId, videoVersion } = req.body;
    await assertPostOwner(Helpers.params(req).postId, `${req.currentUser!.userId}`);
    if (videoId && videoVersion) {
      await Update.prototype.updatePost(req);
    } else {
      await Update.prototype.addImageToExistingPost(req);
    }
    res.status(HTTP_STATUS.OK).json({ message: 'Post with video updated successfully' });
  }

  private async updatePost(req: Request): Promise<void> {
    const { post, bgColor, feelings, privacy, gifUrl, imgVersion, imgId, profilePicture, videoId, videoVersion } = req.body;
    const { postId } = Helpers.params(req);
    const updatedPost: IPostDocument = {
      post,
      bgColor,
      // Left out (or empty): the post keeps its privacy.
      privacy: privacy || undefined,
      feelings,
      gifUrl,
      profilePicture,
      imgId: imgId ? imgId : '',
      imgVersion: imgVersion ? imgVersion : '',
      videoId: videoId ? videoId : '',
      videoVersion: videoVersion ? videoVersion : ''
    } as IPostDocument;

    const postUpdated: IPostDocument = await postCache.updatePostInCache(postId, updatedPost);
    await emitPostUpdated(postUpdated);
    postQueue.addPostJob('updatePostInDB', { key: postId, value: postUpdated });
  }

  private async addImageToExistingPost(req: Request): Promise<void> {
    const { post, bgColor, feelings, privacy, gifUrl, profilePicture, image, video } = req.body;
    const { postId } = Helpers.params(req);
    const result: IMediaUploadResult = image ? await uploadImage(image, 'posts') : await uploadVideo(video, 'posts');
    const updatedPost: IPostDocument = {
      post,
      bgColor,
      // Left out (or empty): the post keeps its privacy.
      privacy: privacy || undefined,
      feelings,
      gifUrl,
      profilePicture,
      imgId: image ? result.publicId : '',
      imgVersion: image ? result.version : '',
      videoId: video ? result.publicId : '',
      videoVersion: video ? result.version : ''
    } as IPostDocument;

    const postUpdated: IPostDocument = await postCache.updatePostInCache(postId, updatedPost);
    await emitPostUpdated(postUpdated);
    postQueue.addPostJob('updatePostInDB', { key: postId, value: postUpdated });
    if (image) {
      imageQueue.addImageJob('addImageToDB', {
        key: `${req.currentUser!.userId}`,
        imgId: result.publicId,
        imgVersion: result.version,
        postId
      });
    }
  }
}
