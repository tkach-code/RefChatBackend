import mongoose from 'mongoose';
import { notificationService } from '@service/db/notification.service';
import { NotificationModel } from '@notification/models/notification.schema';
import { hiddenUserIds } from '@global/helpers/visibility';

jest.mock('@service/queues/base.queue');
jest.mock('@global/helpers/visibility', () => ({ hiddenUserIds: jest.fn() }));

const ME = '6064861bc25eaa5a5d2f9b01';
const BLOCKED = '6064861bc25eaa5a5d2f9b03';

describe('notificationService.getNotifications', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(NotificationModel, 'aggregate').mockResolvedValue([]);
  });

  const firstMatch = (): Record<string, unknown> =>
    (jest.mocked(NotificationModel.aggregate).mock.calls[0][0] as unknown as Record<string, unknown>[])[0];

  it('should leave out notifications from users in a block with the recipient', async () => {
    jest.mocked(hiddenUserIds).mockResolvedValueOnce(new Set([BLOCKED, 'not-an-id']));

    await notificationService.getNotifications(ME);

    expect(hiddenUserIds).toHaveBeenCalledWith(ME);
    expect(firstMatch()).toEqual({
      $match: { userTo: new mongoose.Types.ObjectId(ME), userFrom: { $nin: [new mongoose.Types.ObjectId(BLOCKED)] } }
    });
  });

  it('should match only the recipient when they hide nobody', async () => {
    jest.mocked(hiddenUserIds).mockResolvedValueOnce(new Set());

    await notificationService.getNotifications(ME);

    expect(firstMatch()).toEqual({ $match: { userTo: new mongoose.Types.ObjectId(ME) } });
  });
});
