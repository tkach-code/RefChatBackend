import { Job } from 'bullmq';
import Logger from 'bunyan';
import { config } from '@root/config';
import { commentService } from '@service/db/comment.service';
import { PostNotSavedError, waitForPost } from '@global/helpers/wait-for-post';

const log: Logger = config.createLogger('commentWorker');

class CommentWorker {
  async addCommentToDB(job: Job, token?: string): Promise<void> {
    try {
      const { data } = job;
      await commentService.addCommentToDB(data);
      await job.updateProgress(100);
    } catch (error) {
      if (error instanceof PostNotSavedError) {
        return waitForPost(job, token, error);
      }
      log.error(error);
      throw error;
    }
  }
}

export const commentWorker: CommentWorker = new CommentWorker();
