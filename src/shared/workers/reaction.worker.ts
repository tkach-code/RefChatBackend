import { Job } from 'bull';
import Logger from 'bunyan';
import { config } from '@root/config';
import { reactionService } from '@service/db/reaction.service';

const log: Logger = config.createLogger('reactionWorker');

class ReactionWorker {
  async addReactionToDB(job: Job): Promise<void> {
    try {
      const { data } = job;
      await reactionService.addReactionDataToDB(data);
      job.progress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }

  async removeReactionFromDB(job: Job): Promise<void> {
    try {
      const { data } = job;
      await reactionService.removeReactionDataFromDB(data);
      job.progress(100);
    } catch (error) {
      log.error(error);
      throw error;
    }
  }
}

export const reactionWorker: ReactionWorker = new ReactionWorker();
