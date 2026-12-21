# Feature: Auth

[Index](../README.md) · [API reference](../07-api-reference.md#auth) · Source: [`api/src/features/auth`](../../api/src/features/auth)

| Part | Files |
|---|---|
| Routes | [`authRoutes.ts`](../../api/src/features/auth/routes/authRoutes.ts) (public), [`currentRoutes.ts`](../../api/src/features/auth/routes/currentRoutes.ts) (protected) |
| Controllers | [`signup.ts`](../../api/src/features/auth/controllers/signup.ts), [`signin.ts`](../../api/src/features/auth/controllers/signin.ts), [`signout.ts`](../../api/src/features/auth/controllers/signout.ts), [`password.ts`](../../api/src/features/auth/controllers/password.ts), [`current-user.ts`](../../api/src/features/auth/controllers/current-user.ts) |
| Schemes | [`signup.ts`](../../api/src/features/auth/schemes/signup.ts), [`signin.ts`](../../api/src/features/auth/schemes/signin.ts), [`password.ts`](../../api/src/features/auth/schemes/password.ts) |
| Model | [`auth.schema.ts`](../../api/src/features/auth/models/auth.schema.ts) (bcrypt pre-save hook, `comparePassword`, `hashPassword`) |
| Interfaces | [`auth.interface.ts`](../../api/src/features/auth/interfaces/auth.interface.ts) (`AuthPayload`, `IAuthDocument`, the `Express.Request.currentUser` augmentation) |
| Services | [`auth.service.ts`](../../api/src/shared/services/db/auth.service.ts), [`user.service.ts`](../../api/src/shared/services/db/user.service.ts), [`user.cache.ts`](../../api/src/shared/services/redis/user.cache.ts) |
| Queues | [`user.queue.ts`](../../api/src/shared/services/queues/user.queue.ts), [`email.queue.ts`](../../api/src/shared/services/queues/email.queue.ts) |
| Tests | [`controllers/test/`](../../api/src/features/auth/controllers/test) |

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
    participant CL as Openinary
    participant US as userService
    participant UC as UserCache
    C->>SU: POST /signup {username, email, password, avatarColor, avatarImage}
    SU->>AS: getUserByUsernameOrEmail (Mongo)
    alt exists
        SU-->>C: 400 Invalid credentials
    end
    SU->>SU: authObjectId, userObjectId = new ObjectId(), uId = random 12 digits
    SU->>AS: createAuthUser(authData) (Mongo, hashes the password)
    alt duplicate key (11000)
        SU-->>C: 400 Invalid credentials
    end
    SU->>CL: uploadImage(avatarImage, 'profile') → profilePicture = url
    SU->>US: addUserData(userData) (Mongo)
    SU->>UC: saveUserToCache(userObjectId, uId, userData)<br/>ZADD user + HSET users:{id}
    SU->>SU: JwtHelper.sign({userId, uId, email, username, avatarColor})
    SU-->>C: 201 {user, token} + session cookie
```

- **Auth and User are written to Mongo in the request**, not through the queue, because signin reads both from Mongo (`getAuthUserByUsername`, then `getUserByAuthId`). Signin works as soon as signup returns.
- **Duplicates:** `Auth.username` and `Auth.email` have unique indexes (both values are stored normalized). The `getUserByUsernameOrEmail` check answers the common case; when two signups for one name race past it, the second insert fails with error 11000, which is returned as 400 "Invalid credentials".
- **Rollback:** if the avatar upload, the User insert or the cache write fails after the Auth insert, the Auth and User documents are deleted so the username and email can be used again. An avatar uploaded before a later failure is left in Openinary.
- The password is hashed when `AuthModel.create` runs the pre-save hook. The user object that is cached and returned has no password field.
- The unique indexes are built by Mongoose on startup (`autoIndex`). If the `Auth` collection already holds duplicate usernames or emails, the build fails and is logged (`Could not build the Auth unique indexes`); remove the duplicates and restart.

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

The token expires one hour after it is issued (`PASSWORD_RESET_TTL_MS` in [`password.ts`](../../api/src/features/auth/controllers/password.ts)); `getAuthUserByPasswordToken` accepts it only while `passwordResetExpires` is in the future, and a successful reset clears it.

## Validation limits

Username and password: 4–8 characters. These limits come from the Joi schemes and are shared with change-password in [user](user.md).
