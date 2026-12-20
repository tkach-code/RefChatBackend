# 8. Email and media

[← API reference](07-api-reference.md) · [Index](README.md) · Next: [Testing →](09-testing.md)

## 8.1 Email

```mermaid
flowchart LR
    ctl["Controller / DB service"] -- "render template → HTML string" --> tpl["*Template.render (EJS)"]
    ctl -- "emailQueue.addEmailJob(name, {receiverEmail, template, subject})" --> q[(emails queue)]
    q --> w["emailWorker.addNotificationEmail"]
    w --> mt["mailTransport.sendEmail"]
    mt --> mp["nodemailer → Mailpit<br/>SMTP_HOST:SMTP_PORT"]
```

- Transport: [`src/shared/services/emails/mail.transport.ts`](../src/shared/services/emails/mail.transport.ts). The sender name is `RefChatBackend App <SENDER_EMAIL>`.
- The template is rendered **before** enqueueing. The job carries the final HTML.
- Every environment sends email to [Mailpit](https://mailpit.axllent.org/) over plain SMTP (no auth, no TLS) at `SMTP_HOST`/`SMTP_PORT` (default `localhost:1025`). No email reaches a real inbox.
- Locally, `docker compose up -d` starts Mailpit; open http://localhost:8025 (login `admin` / `YH2xFchzgufv`) to see the emails. On a deployed server, point `SMTP_HOST` at a Mailpit instance it can reach.
- `sendEmail` awaits the send and throws `BadRequestError` on failure, so the BullMQ job fails and is retried.

### Templates

| Template | Files | Used by |
|---|---|---|
| Forgot password (reset link `CLIENT_URL/reset-password?token=…`) | [`forgot-password-template.ts`](../src/shared/services/emails/templates/forgot-password/forgot-password-template.ts) + `.ejs` | `POST /forgot-password` |
| Password reset confirmation (username, email, IP, date) | [`reset-password-template.ts`](../src/shared/services/emails/templates/reset-password/reset-password-template.ts) + `.ejs` | reset-password, change-password |
| Generic notification (username, header, message) | [`notification-template.ts`](../src/shared/services/emails/templates/notifications/notification-template.ts) + [`notification.ejs`](../src/shared/services/emails/templates/notifications/notification.ejs) | comment, reaction, follow, direct message |

Templates are read with `fs.readFileSync(__dirname + '/x.ejs')`. `tsc` emits only `.js`, so `npm run build` ends with [`tools/copy-assets.js`](../tools/copy-assets.js), which copies every `.ejs` under `src/` to the same path under `build/src/`. A new runtime file type (not `.ts`) must be added to `ASSET_EXTENSIONS` there.

### Adding a new email

1. Add an `.ejs` file and a small renderer class next to the existing ones (or reuse `notificationTemplate`).
2. Register a job name in [`email.queue.ts`](../src/shared/services/queues/email.queue.ts): `this.processJob('myEmail', 5, emailWorker.addNotificationEmail)`.
3. Enqueue it: `emailQueue.addEmailJob('myEmail', { receiverEmail, template, subject })`.

## 8.2 Media (Openinary)

Images and videos are stored in a self-hosted [Openinary](https://github.com/openinary/openinary) instance (the `openinary` service in `docker-compose.yml`, API on http://localhost:4000).

Helpers:

- [`media-upload.ts`](../src/shared/globals/helpers/media-upload.ts): `uploadImage(file, folder)` and `uploadVideo(file, folder)` post the file to `POST {OPENINARY_URL}/upload` (multipart, `Authorization: Bearer {OPENINARY_API_KEY}`) and resolve with `IMediaUploadResult { publicId, version, url }`.
- [`media-url.ts`](../src/shared/globals/helpers/media-url.ts): `mediaUrl(publicId)` builds `{OPENINARY_PUBLIC_URL}/t/{publicId}`; `publicIdFromUrl(url)` does the reverse for our own URLs (dropping a transformation segment and query string) and returns `undefined` for any other host; `mediaVersion()` is the current time in seconds.

Rules:

- `file` must be a **base64 data URL** (which is why the JSON body limit is 50 MB). Its MIME type picks the extension: images jpg/png/gif/webp/avif/heic/heif, videos mp4/mov/webm. Openinary checks the bytes against that extension and rejects files over 50 MB (`MAX_FILE_SIZE_MB`).
- Every upload gets a new name, `{folder}/{uuid}.{ext}`. Openinary never overwrites: a name already taken gets a ` (1)` suffix, so the helpers always store the `path` Openinary returns. `publicId` is that path.
- Openinary has no asset versions. The `*Version` fields (`imgVersion`, `videoVersion`, `bgImageVersion`) still get a value, the upload time in seconds, so their shape and the `imgId && imgVersion` checks stay as they were with Cloudinary. Clients may use it to bust caches.
- The helpers **throw**: `BadRequestError` (400) for input the client can fix (not a data URL, unsupported type, Openinary's per-file errors such as wrong content or too large), `ServerError` (503, generic message) when Openinary is unreachable or refuses the key. Controllers just `await` them.
- Delivery: `GET {OPENINARY_PUBLIC_URL}/t/{publicId}` serves the file. Locally `OPENINARY_PUBLIC_URL` is `http://localhost:8000/media`, so files come through the Kong gateway, which passes only GET and HEAD on `/media/t/` to Openinary ([14-api-gateway.md](14-api-gateway.md#142-routes)) (images are converted to WebP when the browser accepts it). Clients can add transformations, e.g. `/t/w_200,h_200,c_fill/{publicId}`. The first request for a new variant may return `202` with `Retry-After` while it renders.

### Where uploads happen

| Use | Folder | Stored as |
|---|---|---|
| Signup avatar | `profile` | `profilePicture` URL |
| Profile picture | `profile` | `profilePicture` URL + `Image` doc (`imgId` = path) |
| Background image | `background` | `bgImageId` (path) + `bgImageVersion` on User + `Image` doc |
| Post image / video | `posts` | `imgId`/`imgVersion` or `videoId`/`videoVersion` on Post (+ `Image` doc for images) |
| Chat image | `chat` | `selectedImage` URL on Message |

Clients build a media URL from an id as `{OPENINARY_PUBLIC_URL}/t/{imgId}` (the version is not part of it).

### Deleting files

The delete workers remove a file from Openinary (`DELETE /storage/{path}`, [`deleteMedia`](../src/shared/globals/helpers/media-upload.ts)) after the Mongo records are gone, through [`mediaService.deleteIfUnused`](../src/shared/services/db/media.service.ts):

- Only when no Post (`imgId`/`videoId`), Image (`imgId`/`bgImageId`) or User (`bgImageId`, `profilePicture` URL) still points to the path. A post image is also a gallery `Image`, so it stays until both are deleted.
- Only paths this app created (`<folder>/<uuid>.<ext>`). Openinary deletes folders recursively, so anything else is refused.
- Chat images and files replaced by a post or profile update are never deleted.

### Getting an API key

Openinary prints an API key once, on its very first start. `make openinary-key` (also run by `make setup`) reads it from the container log and writes `OPENINARY_API_KEY` into `.env`. If the log no longer has it, remove the service's `.data/openinary/data` folder and start the service again (the command prints the exact steps). The app logs a warning at startup when `OPENINARY_API_KEY` is empty.

### Not migrated

- Media stored before the switch keeps its Cloudinary URLs and ids. Nothing copies those assets to Openinary.
- Deleting images (`DELETE /images/...`) still removes only the `Image` document. Nothing is deleted from Openinary, although it has `DELETE /storage/{path}`; an asset may still be in use as a profile picture, background or post image.
