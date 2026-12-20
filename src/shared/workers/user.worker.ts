import { Job } from 'bullmq';
import Logger from 'bunyan';
import { config } from '@root/config';
import { userService } from '@service/db/user.service';

const log: Logger = config.createLogger('userWorker');

class UserWorker {
  async addUserToDB(job: Job): Promise<void> {
    try {
      const { value } = job.data;
      await userService.addUserData(value);
      await job.updateProgress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }

  async updateUserInfo(job: Job): Promise<void> {
    try {
      const { key, value } = job.data;
      await userService.updateUserInfo(key, value);
      await job.updateProgress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }

  async updateSocialLinks(job: Job): Promise<void> {
    try {
      const { key, value } = job.data;
      await userService.updateSocialLinks(key, value);
      await job.updateProgress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }

  async updateNotificationSettings(job: Job): Promise<void> {
    try {
      const { key, value } = job.data;
      await userService.updateNotificationSettings(key, value);
      await job.updateProgress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }
}

export const userWorker: UserWorker = new UserWorker();
