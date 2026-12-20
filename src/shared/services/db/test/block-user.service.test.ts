import mongoose from 'mongoose';
import { blockUserService } from '@service/db/block-user.service';
import { UserModel } from '@user/models/user.schema';

const ME = '6064861bc25eaa5a5d2f9b01';
const OTHER = '6064861bc25eaa5a5d2f9b03';
const id = (value: string) => new mongoose.Types.ObjectId(value);

describe('blockUserService', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('should add each id once, and finish only when Mongo has the block', async () => {
    let finished = false;
    jest
      .spyOn(UserModel, 'bulkWrite')
      .mockImplementation((() => new Promise((resolve) => setImmediate(() => ((finished = true), resolve({}))))) as never);

    await blockUserService.blockUser(ME, OTHER);

    expect(finished).toBe(true);
    expect(UserModel.bulkWrite).toHaveBeenCalledWith([
      { updateOne: { filter: { _id: ME, blocked: { $ne: id(OTHER) } }, update: { $push: { blocked: id(OTHER) } } } },
      { updateOne: { filter: { _id: OTHER, blockedBy: { $ne: id(ME) } }, update: { $push: { blockedBy: id(ME) } } } }
    ]);
  });

  it('should pass on a failed write', async () => {
    jest.spyOn(UserModel, 'bulkWrite').mockRejectedValue(new Error('mongo down'));

    await expect(blockUserService.unblockUser(ME, OTHER)).rejects.toThrow('mongo down');
  });
});
