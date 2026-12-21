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

- Transport: [`api/src/shared/services/emails/mail.transport.ts`](../api/src/shared/services/emails/mail.transport.ts). The sender name is `RefChatBackend App <SENDER_EMAIL>`.
- The template is rendered **before** enqueueing. The job carries the final HTML.
- Every environment sends email to [Mailpit](https://mailpit.axllent.org/) over plain SMTP (no auth, no TLS) at `SMTP_HOST`/`SMTP_PORT` (default `localhost:1025`). No email reaches a real inbox.
- Locally, `docker compose up -d` starts Mailpit; open http://localhost:8025 (login `admin` / `YH2xFchzgufv`) to see the emails. On a deployed server, point `SMTP_HOST` at a Mailpit instance it can reach.
- `sendEmail` awaits the send and throws `BadRequestError` on failure, so the BullMQ job fails and is retried.

### Templates

| Template | Files | Used by |
|---|---|---|
| Forgot password (reset link `CLIENT_URL/reset-password?token=…`) | [`forgot-password-template.ts`](../api/src/shared/services/emails/templates/forgot-password/forgot-password-template.ts) + `.ejs` | `POST /forgot-password` |
| Password reset confirmation (username, email, IP, date) | [`reset-password-template.ts`](../api/src/shared/services/emails/templates/reset-password/reset-password-template.ts) + `.ejs` | reset-password, change-password |
| Generic notification (username, header, message) | [`notification-template.ts`](../api/src/shared/services/emails/templates/notifications/notification-template.ts) + [`notification.ejs`](../api/src/shared/services/emails/templates/notifications/notification.ejs) | comment, reaction, follow, direct message |

Templates are read with `fs.readFileSync(__dirname + '/x.ejs')`. `tsc` emits only `.js`, so `npm run build` ends with [`api/tools/copy-assets.js`](../api/tools/copy-assets.js), which copies every `.ejs` under `api/src/` to the same path under `api/build/src/`. A new runtime file type (not `.ts`) must be added to `ASSET_EXTENSIONS` there.

### Adding a new email

1. Add an `.ejs` file and a small renderer class next to the existing ones (or reuse `notificationTemplate`).
2. Register a job name in [`email.queue.ts`](../api/src/shared/services/queues/email.queue.ts): `this.processJob('myEmail', 5, emailWorker.addNotificationEmail)`.
3. Enqueue it: `emailQueue.addEmailJob('myEmail', { receiverEmail, template, subject })`.

## 8.2 Media (Openinary)

Images and videos are stored in a self-hosted [Openinary](https://github.com/openinary/openinary) instance (the `openinary` service in `docker-compose.yml`, the full `openinary/openinary` image: web dashboard on http://localhost:4000, API under http://localhost:4000/api, local only).

Helpers:

- [`media-upload.ts`](../api/src/shared/globals/helpers/media-upload.ts): `uploadImage(file, folder)` and `uploadVideo(file, folder)` post the file to `POST {OPENINARY_URL}/upload` (multipart, `Authorization: Bearer {OPENINARY_API_KEY}`) and resolve with `IMediaUploadResult { publicId, version, url }`.
- [`media-url.ts`](../api/src/shared/globals/helpers/media-url.ts): `mediaUrl(publicId)` builds `{OPENINARY_PUBLIC_URL}/t/{publicId}`; `publicIdFromUrl(url)` does the reverse for our own URLs (dropping a transformation segment and query string) and returns `undefined` for any other host; `mediaVersion()` is the current time in seconds.

Rules:

- `file` must be a **base64 data URL** (which is why the JSON body limit is 50 MB). Its MIME type picks the extension: images jpg/png/gif/webp/avif/heic/heif, videos mp4/mov/webm. Openinary checks the bytes against that extension and rejects files over 50 MB (`MAX_FILE_SIZE_MB`).
- Every upload gets a new name, `{folder}/{uuid}.{ext}`. Openinary never overwrites: a name already taken gets a ` (1)` suffix, so the helpers always store the `path` Openinary returns. `publicId` is that path.
- Openinary has no asset versions. The `*Version` fields (`imgVersion`, `videoVersion`, `bgImageVersion`) still get a value, the upload time in seconds, so their shape and the `imgId && imgVersion` checks stay as they were with Cloudinary. Clients may use it to bust caches.
- The helpers **throw**: `BadRequestError` (400) for input the client can fix (not a data URL, unsupported type, Openinary's per-file errors such as wrong content or too large), `ServerError` (503, generic message) when Openinary is unreachable or refuses the key. Controllers just `await` them.
- Delivery: `GET {OPENINARY_PUBLIC_URL}/t/{publicId}` serves the file. Locally `OPENINARY_PUBLIC_URL` is `http://localhost:8000/media`, so files come through the Kong gateway, which passes only GET and HEAD on `/media/t/` to Openinary ([13-api-gateway.md](13-api-gateway.md#132-routes)) (images are converted to WebP when the browser accepts it). Clients can add transformations, e.g. `/t/w_200,h_200,c_fill/{publicId}`. The first request for a new variant may return `202` with `Retry-After` while it renders.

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

The delete workers remove a file from Openinary (`DELETE /storage/{path}`, [`deleteMedia`](../api/src/shared/globals/helpers/media-upload.ts)) after the Mongo records are gone, through [`mediaService.deleteIfUnused`](../api/src/shared/services/db/media.service.ts):

- Only when no Post (`imgId`/`videoId`), Image (`imgId`/`bgImageId`) or User (`bgImageId`, `profilePicture` URL) still points to the path. A post image is also a gallery `Image`, so it stays until both are deleted.
- Only paths this app created (`<folder>/<uuid>.<ext>`). Openinary deletes folders recursively, so anything else is refused.
- Chat images and files replaced by a post or profile update are never deleted.

### Getting an API key

On its very first start (empty `.data/openinary/data`), Openinary creates the admin account and an API key from the `OPENINARY_ADMIN_*` and `OPENINARY_GENERATE_API_KEY` settings in `docker-compose.yml`, and prints the key once in its log. [`tools/openinary-key.js`](../tools/openinary-key.js) keeps a working key in `api/.env`:

| Command | Does |
|---|---|
| `make openinary-key` (run by `make up` and `make setup`) | Keeps `OPENINARY_API_KEY` while Openinary accepts it (checked with `GET /api/api-keys/list`) and warns 30 days before it expires. Otherwise saves the key from Openinary's log. So the first-start key never overwrites a newer one. Then sets every key's rate limit to `OPENINARY_API_KEY_RATE_LIMIT` (below) |
| `make openinary-key-renew` | Creates a new key with the current one (`POST /api/api-keys/create`) and saves it. Keys expire after a year. The old key stays valid until it expires; restart the backend (`make up`, or `make dev` again) so it reads the new one |

- **Dashboard:** http://localhost:4000, sign in with `admin@refchat.local` / `YH2xFchzgufv`: browse the media, manage API keys (create, revoke), see the video queue.
- **No working key** (expired, or the log no longer has it): create one in the dashboard under API keys and put it into `api/.env`, or remove `.data/openinary/data` and run `make up` so Openinary starts fresh and prints a new one (the command prints these steps).
- The admin settings apply only on the first start: changing them later changes nothing. Change the password in the dashboard instead.
- The app logs a warning at startup when `OPENINARY_API_KEY` is empty.
- **Rate limit.** Openinary allows each API key 100 requests a minute (uploads, deletes, lists), and answers more with 429, which the API reports as 503 ("File upload: Error occurred"). Every e2e test user uploads an avatar at sign-up, so a full UI e2e run needs more: `OPENINARY_API_KEY_RATE_LIMIT` in `api/.env` (1000 for local development) is written to each key's `rateLimitMax` in Openinary's database (`/app/data/auth.db`, with its `sqlite3`) by `make openinary-key`, since Openinary's API can't change it. Openinary reads it on each request, so no restart is needed. Empty leaves the keys as they are.

### Not migrated

- Media stored before the switch keeps its Cloudinary URLs and ids. Nothing copies those assets to Openinary.
- Deleting images (`DELETE /images/...`) still removes only the `Image` document. Nothing is deleted from Openinary, although it has `DELETE /storage/{path}`; an asset may still be in use as a profile picture, background or post image.
