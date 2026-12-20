import mongoose from 'mongoose';
import { UserModel } from '@user/models/user.schema';

// Called in the block request itself, before the cache: Mongo is where hiddenUserIds looks for a user
// whose Redis hash is missing, so a block holds at once for every user, and two requests apply in the
// order they were made (a queued job could run after a later unblock). Both writes are idempotent.
class BlockUserService {
  public async blockUser(userId: string, followerId: string): Promise<void> {
    await UserModel.bulkWrite([
      {
        updateOne: {
          filter: { _id: userId, blocked: { $ne: new mongoose.Types.ObjectId(followerId) } },
          update: {
            $push: {
              blocked: new mongoose.Types.ObjectId(followerId)
            }
          }
        }
      },
      {
        updateOne: {
          filter: { _id: followerId, blockedBy: { $ne: new mongoose.Types.ObjectId(userId) } },
          update: {
            $push: {
              blockedBy: new mongoose.Types.ObjectId(userId)
            }
          }
        }
      }
    ]);
  }

  public async unblockUser(userId: string, followerId: string): Promise<void> {
    await UserModel.bulkWrite([
      {
        updateOne: {
          filter: { _id: userId },
          update: {
            $pull: {
              blocked: new mongoose.Types.ObjectId(followerId)
            }
          }
        }
      },
      {
        updateOne: {
          filter: { _id: followerId },
          update: {
            $pull: {
              blockedBy: new mongoose.Types.ObjectId(userId)
            }
          }
        }
      }
    ]);
  }
}

export const blockUserService: BlockUserService = new BlockUserService();
