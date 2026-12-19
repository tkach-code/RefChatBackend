# Feature: Images

[Index](../README.md) · [API reference](../07-api-reference.md#images) · Source: [`src/features/images`](../../src/features/images)

| Part | Files |
|---|---|
| Routes | [`imageRoutes.ts`](../../src/features/images/routes/imageRoutes.ts) |
| Controllers | [`add-image.ts`](../../src/features/images/controllers/add-image.ts), [`delete-image.ts`](../../src/features/images/controllers/delete-image.ts), [`get-images.ts`](../../src/features/images/controllers/get-images.ts) |
| Schemes | [`images.ts`](../../src/features/images/schemes/images.ts) |
| Model | [`image.schema.ts`](../../src/features/images/models/image.schema.ts) |
| Interfaces | [`image.interface.ts`](../../src/features/images/interfaces/image.interface.ts) (`IFileImageDocument`, `IFileImageJobData`, `IBgUploadResponse`) |
| Services | [`image.service.ts`](../../src/shared/services/db/image.service.ts), [`image.queue.ts`](../../src/shared/services/queues/image.queue.ts), [`image.worker.ts`](../../src/shared/workers/image.worker.ts), [`cloudinary-upload.ts`](../../src/shared/globals/helpers/cloudinary-upload.ts) |
| Socket | [`sockets/image.ts`](../../src/shared/sockets/image.ts) |

The `Image` collection is a per-user **gallery**. It records every profile picture, background image and post image a user uploads. Images have no Redis cache; `GET /images/:userId` always reads Mongo.

## Profile picture

```mermaid
sequenceDiagram
    participant C as Client
    participant A as Add.profileImage
    participant CL as Cloudinary
    participant UC as UserCache
    participant IO as socketIOImageObject
    participant IQ as imageQueue
    C->>A: POST /images/profile {image: dataURL}
    A->>CL: uploads(image, public_id=userId, overwrite, invalidate)
    A->>UC: users:{me}.profilePicture = https://res.cloudinary.com/dyamr9ym3/image/upload/v{ver}/{id}
    A->>IO: emit('update user', user)
    A->>IQ: addUserProfileImageToDB {key, value: url, imgId, imgVersion}
    A-->>C: 200
    IQ-->>IQ: User.profilePicture = url, then Image.create
```

Because `public_id = userId` with `overwrite`, every profile picture **replaces** the previous asset in Cloudinary. Old `Image` documents still point at that same public_id.

## Background image

`POST /images/background {image}` accepts either:

- a **data URL**, which is uploaded and then gives `version` and `public_id`, or
- an **existing Cloudinary URL** (picking a gallery image). In that case `version` and `publicId` are parsed from the last two path segments.

It updates `bgImageId` and `bgImageVersion` in the cache, emits `update user` with `{bgImageId, bgImageVersion, userId}`, and queues `updateBGImageInDB`. That job sets the User fields and creates an `Image` document with `bgImageId`/`bgImageVersion` filled in.

## Delete

| Endpoint | Effect |
|---|---|
| `DELETE /images/:imageId` | Emits `delete image`, then queues `removeImageFromDB` (deletes the `Image` doc). The profile picture and posts are untouched. |
| `DELETE /images/background/:bgImageId` | Finds the `Image` by `bgImageId`, clears the bg fields in the cache, emits, and queues `removeImageFromDB`. **The `User.bgImageId` and `bgImageVersion` fields in Mongo are not cleared.** |

Nothing is deleted from Cloudinary.
