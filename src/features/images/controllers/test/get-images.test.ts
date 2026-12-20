import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { fileDocumentMock, imagesMockRequest, imagesMockResponse } from '@root/mocks/image.mock';
import { Get } from '@image/controllers/get-images';
import { imageService } from '@service/db/image.service';
import { postService } from '@service/db/post.service';
import { getPostsAccess } from '@global/helpers/visibility';
import { IFileImageDocument } from '@image/interfaces/image.interface';
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

jest.useFakeTimers();

describe('Get', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  it('should send correct json response', async () => {
    const req: Request = imagesMockRequest({}, {}, authUserPayload, { imageId: '12345' }) as Request;
    const res: Response = imagesMockResponse();
    jest.spyOn(imageService, 'getImages').mockResolvedValue([fileDocumentMock]);

    await Get.prototype.images(req, res);
    expect(imageService.getImages).toHaveBeenCalledWith(req.params.userId);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: 'User images',
      images: [fileDocumentMock]
    });
  });

  describe('post images seen by another user', () => {
    const OWNER = '6064861bc25eaa5a5d2f9bf4';
    const PUBLIC_POST = '6064861bc25eaa5a5d2f9c01';
    const PRIVATE_POST = '6064861bc25eaa5a5d2f9c02';
    const DELETED_POST = '6064861bc25eaa5a5d2f9c03';
    const image = (imgId: string, postId?: string) => ({ ...fileDocumentMock, imgId, postId }) as unknown as IFileImageDocument;
    const shown = async (images: IFileImageDocument[]) => {
      const req: Request = imagesMockRequest({}, {}, authUserPayload, { userId: OWNER }) as Request;
      const res: Response = imagesMockResponse();
      jest.spyOn(imageService, 'getImages').mockResolvedValue(images);
      await Get.prototype.images(req, res);
      return (jest.mocked(res.json).mock.calls[0][0] as { images: IFileImageDocument[] }).images.map((shownImage) => shownImage.imgId);
    };

    it('should show a post image only to who may see its post, and hide one whose post is gone', async () => {
      jest.mocked(getPostsAccess).mockResolvedValueOnce(
        new Map([
          [PUBLIC_POST, { userId: OWNER, privacy: 'Public' }],
          [PRIVATE_POST, { userId: OWNER, privacy: 'Private' }]
        ])
      );
      jest.spyOn(postService, 'getPostsUsingImages').mockResolvedValue([]);

      const images = await shown([image('pub', PUBLIC_POST), image('priv', PRIVATE_POST), image('gone', DELETED_POST), image('profile')]);

      expect(getPostsAccess).toHaveBeenCalledWith([PUBLIC_POST, PRIVATE_POST, DELETED_POST]);
      // Only the image without a postId is looked up by imgId.
      expect(postService.getPostsUsingImages).toHaveBeenCalledWith(OWNER, ['profile']);
      expect(images).toEqual(['pub', 'profile']);
    });
  });
});
