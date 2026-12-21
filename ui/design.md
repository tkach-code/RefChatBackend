# RefChat — UI Design Guide

Version 1.0 · Implementation reference for human and AI developers building the RefChat web app in `ui/`

## 1. Product vision

RefChat is a small, intimate real-time social network. Its interface borrows from Japanese stationery, personal journals and independent printed publications: it should feel like opening a well-loved notebook shared with friends, and exchanging letters with them, not like consuming an algorithmic content feed.

Design priorities: calm reading, personal expression, meaningful conversation, fast loading and accessible interaction. The notebook metaphor is visual, not a requirement to simulate physical paper literally. In user-facing copy a post may be called a *note*, matching the metaphor; in code, API calls and data it stays a `post`.

Scope: the UI covers what the backend in `api/` supports today (see `doc/07-api-reference.md`):

- Sign up, sign in, sign out, forgot and reset password, change password.
- Posts with text, a background color, a feeling, a GIF, one image or one video, and a privacy level (`Public`, `Followers`, `Private`); edit and delete own posts.
- Six reactions on posts (`like`, `love`, `happy`, `wow`, `sad`, `angry`) and flat comments.
- Follow, unfollow, block and unblock; user list, suggestions and search by username.
- Profiles with avatar, cover image, quote, work, school, location and social links; a user's photos.
- Private one-to-one chat with text, GIFs and images, read state, message reactions and deletion.
- In-app notifications for comments, reactions and follows, with email notification settings.
- Real-time updates over Socket.IO (new posts, reactions, comments, notifications, messages, who is online).

Not supported by the backend, so not part of the UI until the API adds them: bookmarks, a following-only feed, post search, post titles, nested replies, comment editing or deletion, reporting, muting and stored image alt text. Section 13 lists these gaps.

## 2. Visual direction

- Warm off-white paper, graphite text, muted vermilion accents, thin ruled lines and generous whitespace.
- Editorial typography, asymmetric but orderly compositions, small handwritten accents and restrained stationery details.
- Avoid generic dashboard cards, gradients, glassmorphism, oversized rounded containers, heavy shadows, neon colors and decorative animation.
- Avoid excessive paper textures, fake handwriting for body text, overlapping interactive elements and simulated page turns.
- Use familiar interaction labels even when visual treatments are unconventional.
- Chat follows the same language: correspondence on a sheet of paper, not colored chat bubbles.

## 3. Design tokens

Use semantic CSS variables; components must not hard-code colors or spacing.

```css
:root {
  color-scheme: light;
  --paper: #F7F4EB;
  --surface: #FFFCF5;
  --ink: #292821;
  --muted: #666258;
  --rule: #D8D2C4;
  --control-border: #8A8478;
  --accent: #A43D32;
  --accent-soft: #F3E2DB;
  --success: #38644B;
  --danger: #A52D32;
  --focus: #235C9E;
  --font-body: 'Inter', system-ui, sans-serif;
  --font-heading: 'Lora', Georgia, serif;
  --font-mono: 'IBM Plex Mono', monospace;
  --space-1: 4px;
  --space-2: 8px;
  --space-3: 12px;
  --space-4: 16px;
  --space-5: 24px;
  --space-6: 32px;
  --space-7: 48px;
  --space-8: 64px;
  --radius: 4px;
  --reading-width: 680px;
  --layout-width: 1200px;
}
```

Typography: body 16px/1.65; post text 16–18px/1.65; metadata 13px/1.5; section headings 24px/1.3; page titles 32–40px/1.15. Use serif headings and sans-serif body. Monospace is reserved for dates, page numbers and small labels. Optional handwritten font may appear only in decorative labels, never essential content. Self-host fonts where licensing permits; provide fallbacks. Validate contrast rather than assuming every token combination passes.

User-chosen colors (a user's `avatarColor`, a post's `bgColor`) are data, not tokens. Section 6 says where they may appear.

## 4. Application shell

Desktop (>= 1100px): centered three-column composition: 200px navigation, flexible reading column up to 680px, 220px contextual rail, 24–32px gaps. Header contains wordmark, user search and account menu (profile, settings, sign out). Left navigation resembles a notebook index, with unread counts for Chat and Activity. Right rail contains suggested people (`/user/profile/user/suggestions`) and followed people who are online (the `user online` socket event); omit a section when it is empty.

Tablet (768–1099px): navigation and reading column; hide contextual rail or move it below content. Mobile (< 768px): one column, 16px gutters, compact header and bottom navigation with Home, Search, Write, Chat and Activity; Profile and Settings stay reachable from the account menu in the header. Respect safe areas. No horizontal scrolling at 320px.

```text
 REFCHAT                              Search    Account
 ------------------------------------------------------
 INDEX          TODAY / 20 DEC           IN THE MARGINS
 Home           [ Write a note... ]      People to follow
 Photos         --------------------     Online now
 Videos         avatar  Name · date
 People         A small observation...
 Chat  (2)      [ photograph ]
 Activity (3)   React  Comment
 Profile        --------------------
                Next note...
```

## 5. Navigation and screens

| Route (suggested) | Purpose | API |
|---|---|---|
| / | Chronological feed of every post the user may see | `GET /post/all/:page` |
| /photos | Posts with an image or GIF | `GET /post/images/:page` |
| /videos | Posts with a video | `GET /post/videos/:page` |
| /notes/new | Full composer (an inline composer also sits on Home) | `POST /post`, `/post/image/post`, `/post/video/post` |
| /notes/:id, /notes/:id/edit | Note detail with its reactions and comments; editing reuses the composer | `GET /post/:postId`, reactions and comments endpoints; `PUT /post/:postId`, `/post/image/:postId`, `/post/video/:postId` |
| /people | All users, suggestions | `GET /user/all/:page`, suggestions |
| /people/:username (+ /photos, /followers, /following) | Personal notebook / profile; Following on one's own profile only (the API lists only the current user's) | The API has no lookup by name: `GET /user/profile/search/:query` (exact match) → `GET /user/profile/:userId` (gives `uId`) → `GET /user/profile/posts/:username/:userId/:uId`; `GET /images/:userId` |
| /people/:username/followers | Followers of a user | `GET /user/followers/:userId` |
| /following | People the current user follows (redirects to their profile's Following) | `GET /user/following` |
| /search | Find people by username | `GET /user/profile/search/:query` |
| /chat | Conversation list | `GET /chat/message/conversation-list` |
| /chat/:username | One conversation | `GET /chat/message/user/:receiverId` |
| /activity | Notifications: comments, reactions, follows | `GET /notifications` |
| /settings | Profile info, social links, password, notification emails, blocked people | `PUT /user/profile/*` |
| /login, /signup | Authentication | `POST /signin`, `POST /signup` |
| /forgot-password, /reset-password?token=… | Password recovery (the API's reset email links to `CLIENT_URL/reset-password?token=…`) | `POST /forgot-password`, `POST /reset-password/:token` |

API paths are under `/api/v1`. Use real links, browser history and deep links. Indicate the active destination with ink weight and a small accent mark, not color alone. Route names are illustrative; integrate the routing conventions of the stack that `ui/` adopts.

## 6. Core components

### Note / feed item

A note is an editorial entry, not a floating card. Use a horizontal rule between entries, with optional subtle margin numbering. Header: 36–40px avatar, username, timestamp, privacy indicator (an icon with an accessible label for `Followers` and `Private`; `Public` needs none) and overflow menu. Body: plain text with preserved paragraph breaks, the feeling if set ("feeling happy", in body type, not as decoration), and the attachment. Footer: React and Comment, with counts from the post's `reactions` and `commentsCount` and a short "Commented by…" line from `GET /post/commentsnames/:postId`. Overflow menu includes only authorized actions: Edit and Delete for the author's own posts.

Reactions: one React control that applies `like` on a single press and opens a picker with the six types (Like, Love, Happy, Wow, Sad, Angry) on long press, hover or a separate "More reactions" button. Each type has a line icon plus its name; a filled stamp-like mark shows the current user's reaction. A user has at most one reaction per post: choosing another replaces it, choosing the same one removes it (`DELETE /post/reaction/...`). The count opens a list of who reacted, filterable by type.

Background color: a text-only post may carry a `bgColor`. Show it as a narrow color tab in the margin or a light tint behind the text, never as a full saturated block, and keep text in `--ink` only when the contrast passes 4.5:1; otherwise show the tab alone. The composer offers the six `--tint-*` paper tints rather than a free color picker.

GIFs are displayed wherever a post or message has a `gifUrl`, but v1 offers no way to add one: a GIF picker needs an external search service and is deferred.

Images: preserve aspect ratio, constrain width, reserve dimensions to prevent layout shift, lazy-load below the fold. Use a simple photograph border sparingly. A post has at most one image or one video, plus an optional GIF. Tapping an image opens an accessible viewer. Never crop meaningful content without an option to view the original. Media URLs come from Openinary through the gateway (`/media/t/...`); use them as given.

Video: native `<video>` controls, no autoplay, a poster frame where one is available. GIFs: respect `prefers-reduced-motion` by showing a still with a Play control where the stack makes that possible.

### Composer

A blank sheet with a subtle ruled baseline and prompt: “What’s on your mind?” Include multiline input, attachment picker (one image or one video), feeling selector (a fixed list shown as words with a line icon: happy, excited, loved, grateful, relaxed, thoughtful, tired, sad), background tint (six paper tints defined as tokens, `--tint-*`), a privacy selector (Public, Followers, Private; default Public) and a Publish button. Image and video are sent as data URLs; show upload progress, validation and recoverable errors. The gateway rejects a body over 50 MB on upload endpoints and over 1 MB elsewhere (413); base64 makes a file a third larger, so the UI accepts files up to 36 MB: check file size before sending and explain the limit. Preserve the draft on failed submission. Disable duplicate submissions; do not silently discard unsaved text. The API sets no text length limit; do not invent one.

Editing reuses the composer, privacy included (the API keeps the current privacy only when none is sent). An edit with an image or video keeps it, removes it or replaces it; a GIF is kept.

### Comments

Render as margin notes beneath the original entry, using a fine vertical rule and modest indentation. Comments are a single flat list in time order: no nesting, no edit, no delete and no reporting, so show none of those controls. Keep text readable on mobile. Each comment shows avatar, username, timestamp and text. New comments arrive in real time (`update comment`); append them without moving the reader's position.

### Profile

A notebook cover: the cover image (background image, optional), avatar (profile picture, or the user's `avatarColor` with their initial), username, quote as the short bio, work, school and location, social links (Facebook, Instagram, Twitter, YouTube), and counts of posts, followers and following. Actions for another user: Follow or Unfollow, Message, and in the overflow menu Block or Unblock (with a confirmation that says what a block does). On the user's own profile: Edit profile, change avatar and change or remove the cover image.

Below, tabs: Notes (the posts the current user may see), Photos (`GET /images/:userId`) and Followers; the user's own profile adds Following. On their own Photos, the photo viewer offers Remove from Photos, after a confirmation (`DELETE /images/:imageId`). It takes the photo off Photos only: a note or avatar that uses the same file keeps it, and the API deletes the file once nothing uses it, so the confirmation says what stays. Others watching that Photos tab see it go live (`delete image`), and its viewer closes; keyboard focus moves to the photo that takes its place. Personal expression comes from the cover, avatar and avatar color, not arbitrary CSS or HTML. Only the user's own profile shows email and notification settings; another user's profile never shows them.

### Chat

Chat is correspondence: a conversation list on the left (or its own screen on mobile) and the open conversation on the right, both on the same paper surface with ruled separators.

- Conversation list: avatar with an online dot (also announced as text, not color alone), username, the last message excerpt, time, and an unread marker. It updates live from `chat list`.
- Conversation: messages in time order, grouped by sender and day, with a date rule (`--font-mono`) between days. The current user's messages align to the right with an `--accent-soft` margin rule rather than a bubble; the other person's to the left. A message may hold text, a GIF and an image.
- Read state: a small "Read" label under the last message the other person has read (`message read`). Opening a conversation marks it read (`PUT /chat/message/mark-as-read`) and registers the open window (`add-chat-users`; `remove-chat-users` when it closes).
- Message actions: react (the same six types, one per person; choosing one's current reaction takes it back), and on the user's own messages Delete for me and Delete for everyone (after a confirmation). A deleted message leaves a muted "Message deleted" line. The API keeps one `deleteForMe` flag and not who set it, so Delete for me is offered on one's own messages only and hides the message from its author alone; the other person still sees it.
- Composer: single-line input that grows to a few lines, an image attachment, Send. Enter sends, Shift+Enter adds a line break. Keep the draft on failure. GIFs are shown but not offered (no picker, see Attachments). A message sent while the other person has the conversation open (`add chat users`) goes with `isRead: true`, so it counts as read and sends no email.
- Across a block the API answers 403 (and a profile 404): show a plain "You can't message this person" state, never the reason. The open conversation counts as open only while its page is in front.

### Search, people and activity

Search resembles an index: an input for usernames, clear results and empty states. Only people can be searched. People shows all users 12 to a page, with Follow buttons and suggestions on top.

Activity is a chronological list of notifications, newest first (the API returns them unsorted), with readable descriptions ("mira commented on your note", with the comment or the post excerpt and its thumbnail; "mira started following you"), explicit unread indicators (the word "Unread" and a margin mark) and the unread count on the Activity links. Opening one marks it read and leads to the note (a comment to its comments) or, for a follow, to the follower's profile; an unread one also has Mark as read, and each has Delete (no confirmation: it only tidies the list). It updates live: `insert notification` brings the whole list, which replaces the one shown; `update notification` and `delete notification` bring changes made in other tabs. The API changes Mongo in a queue job, so read and deleted states set in this tab are applied over any list that arrives just after. There is no "mark all as read" endpoint, so the UI offers none. Avoid gamification and engagement-pressure copy.

### Settings

Sections on one page with persistent headings, each saved on its own: Profile (quote, work, school, location), Social links (web addresses only, since profiles link only `http(s)` addresses), Avatar and cover (a photo, or the user's initial drawn on their color as at sign-up; remove the cover), Password (current, new, confirm; 4–8 characters; the user stays signed in and the API emails a confirmation), Notifications and Blocked people (with Unblock).

The notification switches mean different things to the API, and the copy says so: `messages` decides only the email about a message (chat itself is unaffected), while `reactions`, `comments` and `follows` decide both the Activity entry and its email (the services create neither when the switch is off). The API returns no new picture address after an upload, so the UI reads the session again. A cover just uploaded can't be removed until the API's queue job has saved its record (a 404 for a moment). Blocked people come from `GET /user/blocked` (added for this page): their profiles and search answer 404 across the block, so nothing else gives their names.

### Authentication

Sign up asks for username (4–8 characters), email, password (4–8 characters), an avatar color from a small palette and an avatar image (both required by the API): the UI draws the image itself, the user's initial on the chosen color as a PNG data URL, unless the user uploads a photo instead. Sign in takes username and password. Forgot password takes an email and always confirms with the same message. Reset password takes the new password twice. Show the API's validation messages inline next to the field they concern. The session is a cookie: no token is stored by the UI.

### Shared controls

Buttons: primary ink or vermilion fill with high-contrast text; secondary outlined; tertiary text. Minimum 44px touch targets. Inputs use thin visible borders, persistent labels and inline errors. Dialogs use a simple paper surface, focus trap, Escape dismissal where safe and focus restoration. Icons are consistent 20–24px line icons; avoid emoji as the sole functional label, reaction types included. Avatars: profile picture, or the user's `avatarColor` with their initial in a color that passes contrast.

## 7. Interaction and state rules

- Chronological feed by default; use explicit Load more rather than endless scroll. The API serves 10 posts a page and continues each page where the previous one ended, so posts created meanwhile do not shift it; requesting page 1 starts over. Preserve position when returning from detail.
- Real time without disruption: a post that arrives over the socket (`add post`) never pushes content down. Show a quiet "2 new notes — Show" line at the top of the feed instead. Updates to visible items (`update post`, `update like`, `update comment`) change them in place; `delete post` removes the item and leaves focus on a sensible neighbor.
- Reactions and follows may update optimistically, but roll back and explain on failure. Prevent duplicate requests.
- Show quiet skeletons for initial loading, a retry action for failures, and meaningful empty states (e.g. “Your notebook is empty. Write your first note.”, “No conversations yet.”).
- Distinguish loading, empty, unauthorized (401: go to sign in and come back), not found (404), forbidden (403), rate limited (429: "Too many requests, try again in a minute"), too large (413), offline and server-error states. Show a lost socket connection as a small "Reconnecting…" status, not an error page.
- Confirm destructive actions: deleting a post, deleting a message for everyone, blocking. There is no undo in the API.
- Do not add fake counts, fabricated content, nonfunctional buttons or simulated success in production.
- Motion: 120–180ms opacity/color transitions; respect prefers-reduced-motion. No scroll hijacking or mandatory animation.

## 8. Accessibility, privacy and safety

Target WCAG 2.2 AA: semantic landmarks, heading hierarchy, keyboard navigation, visible focus, 4.5:1 normal-text contrast, accessible names, live status announcements (new messages, new notes, reconnecting) and reduced motion. Do not rely on color or handwriting to convey meaning: online state, unread state and privacy each need text or an accessible label. Test 200% zoom and narrow screens. Use native controls where possible.

How this is kept (`ui/e2e/tests/accessibility.spec.ts`): every screen, with content in it, runs axe's WCAG 2.2 A/AA rules and must not scroll sideways, on desktop, at 390px and at 320px; the reduced-motion preference must stop transitions; the reaction picker must work with the keyboard alone. A busy button stays focusable (`aria-disabled`, not `disabled`) so the keyboard focus is never dropped to the page while a request runs. The custom switches in Settings draw their thumb in system colors under forced colors (Windows contrast themes). Add each new screen to the sweep.

The API stores no alt text. Until it does, give images a generic but useful text alternative ("Photo shared by mira") and do not show an alt-text field that silently discards its input.

Render user-generated content as text; never inject HTML. Authorization belongs on the server, and the UI follows its answers (`doc/12-privacy-and-blocking.md`):

- Post privacy: `Public` for everyone, `Followers` for followers, `Private` for the author only. Explain each choice in the privacy selector in one line.
- A block hides two users from each other both ways. The API answers 404 for a hidden user or post, as if it did not exist: show the ordinary not-found state and never suggest a block. The blocked user is not told.
- Another user's data never includes their email or settings; the UI must not expect it.
- Do not keep private content in caches or previews beyond the session, and clear in-memory state on sign out.

Do not invent privacy guarantees the backend does not make; flag missing capabilities before exposing related UI.

## 9. Engineering guidance for agents

Stack (decided): Vite, React 19 and TypeScript (type-checked with TypeScript 7, `@typescript/native`, as in `api/`), React Router, TanStack Query for server state, `socket.io-client`, and CSS Modules over the tokens in section 3. No component library. ESLint and Prettier as in `api/`. Tests: Vitest with React Testing Library for logic and key components, Playwright for end-to-end flows (`ui/e2e`). `ui/` is its own npm project with its own `.env`; the root Makefile wraps it (`make ui-dev`, `ui-check`, `ui-e2e`, ...), and a `ui` compose service (nginx serving the build on :3010) starts with `make up`. Development data comes from `make seed`. Inspect the API contracts before implementing: `doc/07-api-reference.md` (endpoints and status codes), `doc/06-realtime-sockets.md` (events), `api/endpoints/*.http` (sample requests) and the interfaces under `api/src/features/*/interfaces/` (payload shapes).

Connecting to the backend:

- The UI is served on its own origin, `http://localhost:3010` (the backend's `CLIENT_URL`), and the browser sends every API and Socket.IO request to the Kong gateway, the single entry point: one setting, `VITE_GATEWAY_URL` (default `http://localhost:3014`), base path `/api/v1`. Never call the API on port 3013 from the UI; only the e2e global setup does, to create test users without the gateway's sign-up rate limit. Only `/api/v1`, `/health`, `/socket.io/` and `/media/t/` are reachable through it.
- Authentication is the `session` cookie: send every request with credentials (`credentials: 'include'`). The UI's origin must equal the backend's `CLIENT_URL` for CORS. In development the cookie is `SameSite=Lax` over HTTP; elsewhere it is `SameSite=None; Secure`, so it needs HTTPS.
- Socket.IO connects through the gateway with `withCredentials: true` (the same cookie authenticates it), emits `setup` once connected, and reconnects automatically. Rejoin state after a reconnect by refetching the open screen.
- Errors come as `{ message, statusCode, status }`; show `message` where it is user-facing.

Suggested component boundaries: AppShell, NotebookNav, NoteList, Note, NoteComposer, ReactionPicker, PrivacySelector, Attachment, CommentThread, ProfileHeader, PeopleList, ChatList, ChatThread, ChatMessage, PresenceDot, ActivityItem, EmptyState, ErrorState, Button, IconButton, TextField and Dialog. Share tokens and primitives; avoid duplicated styling. Keep presentation separate from API adapters, socket handling and server state. Use typed models where the stack supports them, derived from the backend interfaces rather than guessed.

Performance: avoid canvas/WebGL for the notebook metaphor; use CSS, semantic HTML and small SVG accents. Prefer responsive images, lazy loading, stable dimensions and limited font weights. Do not load decorative texture assets if CSS can achieve the effect. Optional dark mode is deferred until a complete accessible palette is defined.

## 10. Implementation sequence

1. Read the API reference, socket events and sample requests; note any change since this guide was written.
2. Implement tokens, typography, controls and responsive shell.
3. Implement authentication (sign up, sign in, password recovery) and the session check (`GET /currentuser`).
4. Implement feed and note component using realistic development fixtures, then integrate the actual API and real-time post events.
5. Implement composer, note detail, reactions and comments.
6. Implement profiles, people, following, search and blocking.
7. Implement chat and activity, with presence and live updates.
8. Implement settings.
9. Add loading/error/empty states, accessibility, responsive and integration tests (`make up` runs the backend for them, `npm run seeds:dev` in `api/` adds users).
10. Review visual consistency; remove unused decoration and fixtures from production.

## 11. Acceptance checklist

- [ ] The interface reads as a calm personal notebook, not a generic card dashboard.
- [ ] Feed, composer, note detail, profile and chat share consistent typography and tokens.
- [x] Layout works at 320, 390, 768, 1024 and 1440px without horizontal overflow (320, 390 and 1280 in every e2e run; 768, 1024 and 1440 checked once in S13).
- [x] Keyboard users can reach and operate every visible action, the reaction picker included.
- [x] Text contrast, focus indicators, image alternatives and reduced motion are verified.
- [ ] Loading, empty, error, long text and missing image cases are tested.
- [ ] Failed writes preserve user input and show actionable feedback.
- [ ] Real-time updates never move content the user is reading.
- [x] All visible production actions work with real backend capabilities; nothing from section 13 is shown.
- [x] Privacy levels and blocks behave as the backend defines them, and a block is never revealed.
- [ ] No unnecessary dependencies, animations or decorative complexity.

## 12. Design decision policy

When this guide conflicts with the API or an accessibility requirement, preserve correctness and accessibility first, then adapt the visual treatment. Treat exact layout dimensions, typography choices and route names as defaults rather than immutable requirements. Ask before changing product scope, privacy semantics or architecture. Record significant design deviations and reasons in `ui/`.

## 13. Backend gaps

Features a notebook social network would want that the API does not offer. Leave them out of the UI; adding one starts in the backend (`doc/11-extending.md`).

| Gap | Effect on the UI |
|---|---|
| Bookmarks | No Save action or Bookmarks screen |
| Following-only feed | Home is the only feed; it already limits `Followers` posts to followers |
| Post search | Search finds people only |
| Single-post endpoint | Added (`GET /post/:postId`): note links and notifications open a note directly |
| Blocked people by name | Added (`GET /user/blocked`): Settings lists them for unblocking |
| GIF search | GIFs are displayed but cannot be added |
| Post titles | No title field |
| Nested replies, comment edit/delete, reporting, muting | Flat comments without those actions |
| Image alt text | Generic text alternatives (section 8) |
| Undo | Confirm destructive actions instead |

The guiding question: does this feature make the experience feel more like a meaningful exchange between people, or merely more like another social media platform?
