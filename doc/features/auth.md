# Feature: Auth

[Index](../README.md) · [API reference](../07-api-reference.md#auth) · Source: [`src/features/auth`](../../src/features/auth)

| Part | Files |
|---|---|
| Routes | [`authRoutes.ts`](../../src/features/auth/routes/authRoutes.ts) (public), [`currentRoutes.ts`](../../src/features/auth/routes/currentRoutes.ts) (protected) |
| Controllers | [`signup.ts`](../../src/features/auth/controllers/signup.ts), [`signin.ts`](../../src/features/auth/controllers/signin.ts), [`signout.ts`](../../src/features/auth/controllers/signout.ts), [`password.ts`](../../src/features/auth/controllers/password.ts), [`current-user.ts`](../../src/features/auth/controllers/current-user.ts) |
| Schemes | [`signup.ts`](../../src/features/auth/schemes/signup.ts), [`signin.ts`](../../src/features/auth/schemes/signin.ts), [`password.ts`](../../src/features/auth/schemes/password.ts) |
| Model | [`auth.schema.ts`](../../src/features/auth/models/auth.schema.ts) (bcrypt pre-save hook, `comparePassword`, `hashPassword`) |
| Interfaces | [`auth.interface.ts`](../../src/features/auth/interfaces/auth.interface.ts) (`AuthPayload`, `IAuthDocument`, `IAuthJob`, the `Express.Request.currentUser` augmentation) |
| Services | [`auth.service.ts`](../../src/shared/services/db/auth.service.ts), [`user.service.ts`](../../src/shared/services/db/user.service.ts), [`user.cache.ts`](../../src/shared/services/redis/user.cache.ts) |
| Queues | [`auth.queue.ts`](../../src/shared/services/queues/auth.queue.ts), [`user.queue.ts`](../../src/shared/services/queues/user.queue.ts), [`email.queue.ts`](../../src/shared/services/queues/email.queue.ts) |
| Tests | [`controllers/test/`](../../src/features/auth/controllers/test) |

## Identity model

A user is **two documents**: `Auth` (credentials and identity) and `User` (profile), linked by `User.authId`. Signup creates both IDs up front. The JWT carries the **User** id as `userId`. See [data model §3.3](../03-data-model.md#auth-and-user-are-split).

Normalization: usernames go through `Helpers.firstLetterUppercase` (`"jOHN"` → `"John"`) and emails are lowercased. Every lookup in `authService` applies the same normalization.

## Signup

```mermaid
sequenceDiagram
    autonumber
    participant C as Client
    participant SU as SignUp.create
    participant AS as authService
    participant CL as Cloudinary
    participant UC as UserCache
    participant AQ as authQueue
    participant UQ as userQueue
    C->>SU: POST /signup {username, email, password, avatarColor, avatarImage}
    SU->>AS: getUserByUsernameOrEmail (Mongo)
    alt exists
        SU-->>C: 400 Invalid credentials
    end
    SU->>SU: authObjectId, userObjectId = new ObjectId(), uId = random 12 digits
    SU->>CL: uploads(avatarImage, public_id=userObjectId, overwrite, invalidate)
    SU->>UC: saveUserToCache(userObjectId, uId, userData)<br/>ZADD user + HSET users:{id}
    SU->>AQ: addAuthUserToDB {value: authData}
    SU->>UQ: addUserToDB {value: userData}
    SU->>SU: JwtHelper.sign({userId, uId, email, username, avatarColor})
    SU-->>C: 201 {user, token} + session cookie
```

- The **password is hashed in the worker**, when `AuthModel.create` runs the pre-save hook. The `userDataForCache` object passed to `addUserToDB` also contains the plain password, but the `User` schema has no password field, so it is dropped.
- Signin reads **Mongo**, not Redis. In the moment between signup and the `addAuthUserToDB` job finishing, signin fails with "Invalid credentials".

## Signin and current user

- `SignIn.read`: look up `Auth` by username, `comparePassword`, then `userService.getUserByAuthId` (aggregate with `$lookup` Auth), sign the JWT, set `req.session = { jwt }`. Returns the merged user document and the token.
- `CurrentUser.read`: `userCache.getUserFromCache(userId)` → falls back to `userService.getUserById`. Returns `{ token: session.jwt, isUser, user }`. The client calls this on page load to restore its session.
- `SignOut.update`: `req.session = null`.

## Forgot and reset password

```mermaid
sequenceDiagram
    participant C as Client
    participant P as Password
    participant AS as authService
    participant EQ as emailQueue
    C->>P: POST /forgot-password {email}
    P->>AS: getAuthUserByEmail
    P->>P: token = randomBytes(20).hex
    P->>AS: updatePasswordToken(authId, token, expires)
    P->>EQ: forgotPasswordEmail (link: CLIENT_URL/reset-password?token=…)
    C->>P: POST /reset-password/:token {password, confirmPassword}
    P->>AS: getAuthUserByPasswordToken (token + expires > now)
    P->>P: set password, clear token, save() → pre-save hash
    P->>EQ: forgotPasswordEmail (confirmation template, IP + date)
```

⚠ The expiry is computed as `Date.now() * 60 * 60 * 1000`, which never expires. See [known issues](../12-known-issues.md).

## Validation limits

Username and password: 4–8 characters. These limits come from the Joi schemes and are shared with change-password in [user](user.md).
