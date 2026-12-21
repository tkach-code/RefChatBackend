import { IFileImageDocument } from '@image/interfaces/image.interface';
import { ImageModel } from '@image/models/image.schema';
import { UserModel } from '@user/models/user.schema';
import mongoose from 'mongoose';
import { mediaService } from '@service/db/media.service';

class ImageService {
  public async addUserProfileImageToDB(userId: string, url: string, imgId: string, imgVersion: string): Promise<void> {
    await UserModel.updateOne({ _id: userId }, { $set: { profilePicture: url } }).exec();
    await this.addImage(userId, imgId, imgVersion, 'profile');
  }

  public async addBackgroundImageToDB(userId: string, imgId: string, imgVersion: string): Promise<void> {
    await UserModel.updateOne({ _id: userId }, { $set: { bgImageId: imgId, bgImageVersion: imgVersion } }).exec();
    await this.addImage(userId, imgId, imgVersion, 'background');
  }

  public async addImage(userId: string, imgId: string, imgVersion: string, type: string, postId?: string): Promise<void> {
    if (postId) {
      // A post's image: once per post and image, so a retried job adds no second record.
      await ImageModel.updateOne(
        { userId, postId, imgId },
        { $setOnInsert: { userId, postId, imgId, imgVersion, bgImageId: '', bgImageVersion: '' } },
        { upsert: true }
      ).exec();
      return;
    }
    await ImageModel.create({
      userId,
      bgImageVersion: type === 'background' ? imgVersion : '',
      bgImageId: type === 'background' ? imgId : '',
      imgVersion,
      imgId
    });
  }

  // The id of the user who uploaded the image, or null when there is no such image.
  public async getImageOwner(imageId: string): Promise<string | null> {
    if (!mongoose.isValidObjectId(imageId)) {
      return null;
    }
    const image = await ImageModel.findById(imageId, { userId: 1 }).lean().exec();
    return image?.userId ? `${image.userId}` : null;
  }

  // Deletes the image record, then the file in Openinary if nothing else uses it.
  public async removeImageFromDB(imageId: string): Promise<void> {
    const image = await ImageModel.findOneAndDelete({ _id: imageId }).lean().exec();
    await mediaService.deleteIfUnused(image?.imgId);
    await mediaService.deleteIfUnused(image?.bgImageId);
  }

  // Also clears the user's bgImageId/bgImageVersion when they still point to this image.
  public async removeBackgroundImageFromDB(userId: string, imageId: string): Promise<void> {
    const image = await ImageModel.findOneAndDelete({ _id: imageId }).lean().exec();
    if (image?.bgImageId) {
      await UserModel.updateOne({ _id: userId, bgImageId: image.bgImageId }, { $set: { bgImageId: '', bgImageVersion: '' } }).exec();
    }
    await mediaService.deleteIfUnused(image?.imgId);
    await mediaService.deleteIfUnused(image?.bgImageId);
  }

  public async getImageByBackgroundId(bgImageId: string): Promise<IFileImageDocument> {
    const image: IFileImageDocument = (await ImageModel.findOne({ bgImageId }).exec()) as IFileImageDocument;
    return image;
  }

  public async getImages(userId: string): Promise<IFileImageDocument[]> {
    const images: IFileImageDocument[] = await ImageModel.aggregate([{ $match: { userId: new mongoose.Types.ObjectId(userId) } }]);
    return images;
  }
}

export const imageService: ImageService = new ImageService();
