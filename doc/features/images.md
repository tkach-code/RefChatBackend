# Feature: Images

[Index](../README.md) · [API reference](../07-api-reference.md#images) · Source: [`api/src/features/images`](../../api/src/features/images)

| Part | Files |
|---|---|
| Routes | [`imageRoutes.ts`](../../api/src/features/images/routes/imageRoutes.ts) |
| Controllers | [`add-image.ts`](../../api/src/features/images/controllers/add-image.ts), [`delete-image.ts`](../../api/src/features/images/controllers/delete-image.ts), [`get-images.ts`](../../api/src/features/images/controllers/get-images.ts) |
| Schemes | [`images.ts`](../../api/src/features/images/schemes/images.ts) |
| Model | [`image.schema.ts`](../../api/src/features/images/models/image.schema.ts) |
| Interfaces | [`image.interface.ts`](../../api/src/features/images/interfaces/image.interface.ts) (`IFileImageDocument`, `IFileImageJobData`, `IBgUploadResponse`) |
| Services | [`image.service.ts`](../../api/src/shared/services/db/image.service.ts), [`image.queue.ts`](../../api/src/shared/services/queues/image.queue.ts), [`image.worker.ts`](../../api/src/shared/workers/image.worker.ts), [`media-upload.ts`](../../api/src/shared/globals/helpers/media-upload.ts), [`media-url.ts`](../../api/src/shared/globals/helpers/media-url.ts) |
| Socket | [`sockets/image.ts`](../../api/src/shared/sockets/image.ts) |

The `Image` collection is a per-user **gallery**. It records every profile picture, background image and post image a user uploads. A post image carries the `postId` of its post (one record per post and image, an upsert, so a retried job adds none), and others see it only while they may see that post ([privacy](../12-privacy-and-blocking.md)). Images have no Redis cache; `GET /images/:userId` reads Mongo, and the posts' privacy from the post cache first.

## Profile picture

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Add.profileImage
    participant CL as Openinary
    participant UC as UserCache
    participant IO as socketIOImageObject
    participant IQ as imageQueue
    C->>A: POST /images/profile {image: dataURL}
    A->>CL: uploadImage(image, 'profile') → {publicId: profile/{uuid}.png, version, url}
    A->>UC: users:{me}.profilePicture = {OPENINARY_PUBLIC_URL}/t/{publicId}
    A->>IO: emit('update user'): ownUser to own sockets, publicUser to others except users across a block
    A->>IQ: addUserProfileImageToDB {key, value: url, imgId, imgVersion}
    A-->>C: 200
    IQ-->>IQ: User.profilePicture = url, then Image.create
```

Every upload gets a new path, so earlier profile pictures stay available and their `Image` documents still point at them.

## Background image

`POST /images/background {image}` accepts either:

- a **data URL**, which is uploaded to the `background` folder and gives `publicId` (the Openinary path) and `version`, or
- an **existing Openinary URL** (picking a gallery image), `{OPENINARY_PUBLIC_URL}/t/[transformations/]{path}`. `publicId` is the path from the URL and `version` is the current time in seconds. Any other URL is rejected with 400 `Invalid image URL`.

It updates `bgImageId` and `bgImageVersion` in the cache, emits `update user` with `{bgImageId, bgImageVersion, userId}` (`userId` holds the user: the own view for the user's sockets, the public view for others), and queues `updateBGImageInDB`. That job sets the User fields and creates an `Image` document with `bgImageId`/`bgImageVersion` filled in.

## Delete

| Endpoint | Effect |
|---|---|
| `DELETE /images/:imageId` | Emits `delete image` (not to users across a block), then queues `removeImageFromDB` (deletes the `Image` doc, then the Openinary file if no post or user still uses it). The profile picture and posts are untouched. |
| `DELETE /images/background/:bgImageId` | Finds the `Image` by `bgImageId`, clears the bg fields in the cache, emits, and queues `removeBackgroundImageFromDB`, which deletes the `Image` doc, clears `User.bgImageId`/`bgImageVersion` and deletes the file if unused. |

Nothing is deleted from Openinary.
