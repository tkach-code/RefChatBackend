import { Job } from 'bullmq';
import Logger from 'bunyan';
import { config } from '@root/config';
import { notificationService } from '@service/db/notification.service';

const log: Logger = config.createLogger('notificationWorker');

class NotificationWorker {
  async updateNotification(job: Job): Promise<void> {
    try {
      const { key } = job.data;
      await notificationService.updateNotification(key);
      await job.updateProgress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }

  async deleteNotification(job: Job): Promise<void> {
    try {
      const { key } = job.data;
      await notificationService.deleteNotification(key);
      await job.updateProgress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }
}

export const notificationWorker: NotificationWorker = new NotificationWorker();
