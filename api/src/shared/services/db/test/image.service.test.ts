import { imageService } from '@service/db/image.service';
import { ImageModel } from '@image/models/image.schema';

const USER = '6064861bc25eaa5a5d2f9b01';
const POST = '6064861bc25eaa5a5d2f9c01';

describe('imageService.addImage', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('should save a post image once per post and image, with its postId', async () => {
    const upsert = jest.spyOn(ImageModel, 'updateOne').mockReturnValue({ exec: async () => ({}) } as never);
    const create = jest.spyOn(ImageModel, 'create');

    await imageService.addImage(USER, 'img1', 'v1', '', POST);

    expect(upsert).toHaveBeenCalledWith(
      { userId: USER, postId: POST, imgId: 'img1' },
      { $setOnInsert: { userId: USER, postId: POST, imgId: 'img1', imgVersion: 'v1', bgImageId: '', bgImageVersion: '' } },
      { upsert: true }
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('should create a profile image record as before', async () => {
    const create = jest.spyOn(ImageModel, 'create').mockResolvedValue({} as never);

    await imageService.addImage(USER, 'img2', 'v2', 'profile');

    expect(create).toHaveBeenCalledWith({ userId: USER, bgImageVersion: '', bgImageId: '', imgVersion: 'v2', imgId: 'img2' });
  });
});
