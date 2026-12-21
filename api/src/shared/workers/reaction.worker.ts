import { Job } from 'bullmq';
import Logger from 'bunyan';
import { config } from '@root/config';
import { reactionService } from '@service/db/reaction.service';
import { PostNotSavedError, waitForPost } from '@global/helpers/wait-for-post';

const log: Logger = config.createLogger('reactionWorker');

class ReactionWorker {
  async addReactionToDB(job: Job, token?: string): Promise<void> {
    try {
      const { data } = job;
      await reactionService.addReactionDataToDB(data);
      await job.updateProgress(100);
    } catch (error) {
      if (error instanceof PostNotSavedError) {
        return waitForPost(job, token, error);
      }
      log.error(error);
      throw error;
    }
  }

  async removeReactionFromDB(job: Job): Promise<void> {
    try {
      const { data } = job;
      await reactionService.removeReactionDataFromDB(data);
      await job.updateProgress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }
}

export const reactionWorker: ReactionWorker = new ReactionWorker();
