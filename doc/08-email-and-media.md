# 8. Email and media

[← API reference](07-api-reference.md) · [Index](README.md) · Next: [Testing →](09-testing.md)

## 8.1 Email

```mermaid
flowchart LR
    ctl["Controller / DB service"] -- "render template → HTML string" --> tpl["*Template.render (EJS)"]
    ctl -- "emailQueue.addEmailJob(name, {receiverEmail, template, subject})" --> q[(emails queue)]
    q --> w["emailWorker.addNotificationEmail"]
    w --> mt["mailTransport.sendEmail"]
    mt -- "NODE_ENV = development | test" --> eth["nodemailer → SMTP_HOST:SMTP_PORT<br/>(Mailpit locally, Ethereal by default)"]
    mt -- otherwise --> sg["@sendgrid/mail<br/>SENDGRID_API_KEY"]
```

- Transport: [`src/shared/services/emails/mail.transport.ts`](../src/shared/services/emails/mail.transport.ts). The sender name is `RefChatBackend App <SENDER_EMAIL>`.
- The template is rendered **before** enqueueing. The job carries the final HTML.
- Development emails go to the SMTP server in `SMTP_HOST`/`SMTP_PORT` (default `smtp.ethereal.email:587`). Auth with `SENDER_EMAIL`/`SENDER_EMAIL_PASSWORD` is sent only when the password is set.
- Locally, `docker compose up -d` starts [Mailpit](https://mailpit.axllent.org/): set `SMTP_HOST=localhost`, `SMTP_PORT=1025` and open http://localhost:8025 to see the emails.

### Templates

| Template | Files | Used by |
|---|---|---|
| Forgot password (reset link `CLIENT_URL/reset-password?token=…`) | [`forgot-password-template.ts`](../src/shared/services/emails/templates/forgot-password/forgot-password-template.ts) + `.ejs` | `POST /forgot-password` |
| Password reset confirmation (username, email, IP, date) | [`reset-password-template.ts`](../src/shared/services/emails/templates/reset-password/reset-password-template.ts) + `.ejs` | reset-password, change-password |
| Generic notification (username, header, message) | [`notification-template.ts`](../src/shared/services/emails/templates/notifications/notification-template.ts) + [`notification.ejs`](../src/shared/services/emails/templates/notifications/notification.ejs) | comment, reaction, follow, direct message |

Templates are read with `fs.readFileSync(__dirname + '/x.ejs')`. **The build (`tsc`) does not copy `.ejs` files to `build/`.** In production the app runs from `build/src/...`, so check that the templates are present there if emails fail. See [12-known-issues.md](12-known-issues.md).

### Adding a new email

1. Add an `.ejs` file and a small renderer class next to the existing ones (or reuse `notificationTemplate`).
2. Register a job name in [`email.queue.ts`](../src/shared/services/queues/email.queue.ts): `this.processJob('myEmail', 5, emailWorker.addNotificationEmail)`.
3. Enqueue it: `emailQueue.addEmailJob('myEmail', { receiverEmail, template, subject })`.

## 8.2 Media (Cloudinary)

Helper: [`src/shared/globals/helpers/cloudinary-upload.ts`](../src/shared/globals/helpers/cloudinary-upload.ts)

| Function | Cloudinary options |
|---|---|
| `uploads(file, public_id?, overwrite?, invalidate?)` | image upload |
| `videoUpload(file, public_id?, overwrite?, invalidate?)` | `resource_type: 'video'`, `chunk_size: 50000` |

- `file` is whatever the client sends: usually a **base64 data URL**, which is why the JSON body limit is 50 MB.
- Both functions **resolve** (never reject) with either the result or the error object. Callers check `result?.public_id` and throw `BadRequestError(result.message)` when it is missing.
- Configured once at startup by `config.cloudinaryConfig()` (`CLOUD_NAME`, `CLOUD_API_KEY`, `CLOUD_API_SECRET`).

### Where uploads happen

| Use | public_id | Stored as |
|---|---|---|
| Signup avatar | `userObjectId` (overwrite + invalidate) | `profilePicture` URL |
| Profile picture | `userId` (overwrite + invalidate) | `profilePicture` URL + `Image` doc |
| Background image | auto | `bgImageId` + `bgImageVersion` on User + `Image` doc |
| Post image / video | auto | `imgId`/`imgVersion` or `videoId`/`videoVersion` on Post (+ `Image` doc for images) |
| Chat image | `userId` (overwrite) | `selectedImage` URL on Message |

**Hard-coded cloud name.** Signup, profile-image and chat controllers build URLs as `https://res.cloudinary.com/dyamr9ym3/image/upload/v{version}/{public_id}`. That is a fixed cloud name, **not** `config.CLOUD_NAME`. When you use your own Cloudinary account, replace these with the configured name.

Deleting images (`DELETE /images/...`) removes only the `Image` document. **Nothing is ever deleted from Cloudinary.**
