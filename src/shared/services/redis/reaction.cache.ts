import { BaseCache } from '@service/redis/base.cache';
import Logger from 'bunyan';
import { find } from 'lodash';
import { config } from '@root/config';
import { ServerError } from '@global/helpers/error-handler';
import { IReactionDocument, IReactions } from '@reaction/interfaces/reaction.interface';
import { Helpers } from '@global/helpers/helpers';
import { applyReactionChange } from '@global/helpers/reaction-counts';

const log: Logger = config.createLogger('reactionsCache');

export class ReactionCache extends BaseCache {
  constructor() {
    super('reactionsCache');
  }

  // Adds or replaces the user's reaction. The counters are recomputed here, from the reaction the cache
  // holds for the user, instead of trusting counters sent by the client.
  public async savePostReactionToCache(key: string, reaction: IReactionDocument, type: string): Promise<IReactions> {
    try {
      if (!this.client.isOpen) {
        await this.client.connect();
      }
      const previous: IReactionDocument | undefined = this.getPreviousReaction(
        await this.client.LRANGE(`reactions:${key}`, 0, -1),
        reaction.username
      );
      const counts: IReactions = applyReactionChange(await this.getPostReactionCounts(key), previous?.type, type);
      const multi: ReturnType<typeof this.client.multi> = this.client.multi();
      if (previous) {
        multi.LREM(`reactions:${key}`, 1, JSON.stringify(previous));
      }
      multi.LPUSH(`reactions:${key}`, JSON.stringify(reaction));
      multi.HSET(`posts:${key}`, 'reactions', JSON.stringify(counts));
      await multi.exec();
      return counts;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  // Removes the user's reaction, if any, and decrements its counter.
  public async removePostReactionFromCache(key: string, username: string): Promise<IReactions> {
    try {
      if (!this.client.isOpen) {
        await this.client.connect();
      }
      const previous: IReactionDocument | undefined = this.getPreviousReaction(
        await this.client.LRANGE(`reactions:${key}`, 0, -1),
        username
      );
      const counts: IReactions = applyReactionChange(await this.getPostReactionCounts(key), previous?.type);
      const multi: ReturnType<typeof this.client.multi> = this.client.multi();
      if (previous) {
        multi.LREM(`reactions:${key}`, 1, JSON.stringify(previous));
      }
      multi.HSET(`posts:${key}`, 'reactions', JSON.stringify(counts));
      await multi.exec();
      return counts;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  private async getPostReactionCounts(key: string): Promise<IReactions | null> {
    const stored: string | null = await this.client.HGET(`posts:${key}`, 'reactions');
    const parsed: unknown = stored ? Helpers.parseJson(stored) : null;
    return parsed && typeof parsed === 'object' ? (parsed as IReactions) : null;
  }

  public async getReactionsFromCache(postId: string): Promise<[IReactionDocument[], number]> {
    try {
      if (!this.client.isOpen) {
        await this.client.connect();
      }
      const reactionsCount: number = await this.client.LLEN(`reactions:${postId}`);
      const response: string[] = await this.client.LRANGE(`reactions:${postId}`, 0, -1);
      const list: IReactionDocument[] = [];
      for (const item of response) {
        list.push(Helpers.parseJson(item));
      }
      return response.length ? [list, reactionsCount] : [[], 0];
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getSingleReactionByUsernameFromCache(postId: string, username: string): Promise<[IReactionDocument, number] | []> {
    try {
      if (!this.client.isOpen) {
        await this.client.connect();
      }
      const response: string[] = await this.client.LRANGE(`reactions:${postId}`, 0, -1);
      const list: IReactionDocument[] = [];
      for (const item of response) {
        list.push(Helpers.parseJson(item));
      }
      const result: IReactionDocument = find(list, (listItem: IReactionDocument) => {
        return listItem?.postId === postId && listItem?.username === username;
      }) as IReactionDocument;

      return result ? [result, 1] : [];
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  private getPreviousReaction(response: string[], username: string): IReactionDocument | undefined {
    const list: IReactionDocument[] = [];
    for (const item of response) {
      list.push(Helpers.parseJson(item) as IReactionDocument);
    }
    return find(list, (listItem: IReactionDocument) => {
      return listItem.username === username;
    });
  }
}
