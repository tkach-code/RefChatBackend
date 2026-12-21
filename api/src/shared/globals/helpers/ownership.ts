import { ForbiddenError, NotFoundError } from '@global/helpers/error-handler';

// Throws 404 when the resource has no owner (it does not exist) and 403 when it belongs to someone else.
export function assertOwner(ownerId: unknown, currentUserId: string, resource: string): void {
  if (ownerId === null || ownerId === undefined || ownerId === '') {
    throw new NotFoundError(`${resource} not found`);
  }
  if (`${ownerId}` !== `${currentUserId}`) {
    throw new ForbiddenError(`You are not allowed to change this ${resource.toLowerCase()}`);
  }
}
