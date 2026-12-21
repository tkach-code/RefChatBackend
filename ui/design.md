# The Notebook — Social Network Design Guide

Version 1.0 · Implementation reference for human and AI developers

## 1. Product vision

The Notebook is a small, intimate social network inspired by Japanese stationery, personal journals and independent printed publications. It should feel like opening a well-loved notebook shared with friends, not consuming an algorithmic content feed.

Design priorities: calm reading, personal expression, meaningful conversation, fast loading and accessible interaction. The notebook metaphor is visual, not a requirement to simulate physical paper literally.

Assumptions: the initial product supports text and image posts, profiles, comments, appreciation, following and bookmarks. Authentication and backend contracts are not specified; adapt to the existing API. These features are proposed scope, not claims about existing functionality.

## 2. Visual direction

- Warm off-white paper, graphite text, muted vermilion accents, thin ruled lines and generous whitespace.
- Editorial typography, asymmetric but orderly compositions, small handwritten accents and restrained stationery details.
- Avoid generic dashboard cards, gradients, glassmorphism, oversized rounded containers, heavy shadows, neon colors and decorative animation.
- Avoid excessive paper textures, fake handwriting for body text, overlapping interactive elements and simulated page turns.
- Use familiar interaction labels even when visual treatments are unconventional.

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

## 4. Application shell

Desktop (>= 1100px): centered three-column composition: 200px navigation, flexible reading column up to 680px, 220px contextual rail, 24–32px gaps. Header contains wordmark, search and account menu. Left navigation resembles a notebook index. Right rail contains optional people, prompts or saved notes; omit if empty.

Tablet (768–1099px): navigation and reading column; hide contextual rail or move it below content. Mobile (< 768px): one column, 16px gutters, compact header and bottom navigation with Home, Search, Write, Activity and Profile. Account and secondary links remain accessible. Respect safe areas. No horizontal scrolling at 320px.

```text
 THE NOTEBOOK                         Search    Account
 ------------------------------------------------------
 INDEX          TODAY / 20 DEC           IN THE MARGINS
 Home           [ Write a note... ]      People
 Following      --------------------     Saved notes
 Bookmarks      avatar  Name · date      Community prompt
 Activity       A small observation...
 Profile        [ photograph ]
                Appreciate  Reply  Save
                --------------------
                Next note...
```

## 5. Navigation and screens

| Route (suggested) | Purpose |
|---|---|
| / | Chronological notebook feed |
| /following | Notes from followed people |
| /notes/new | Full composer, optional inline composer on home |
| /notes/:id | Note detail and discussion |
| /people/:handle | Personal notebook / profile |
| /search | Find notes and people |
| /bookmarks | Private saved notes |
| /activity | Replies, follows and appreciation |
| /settings | Account, privacy and preferences |
| /login | Authentication |

Use real links, browser history and deep links. Indicate the active destination with ink weight and a small accent mark, not color alone. Route names are illustrative; integrate existing routing conventions.

## 6. Core components

### Note / feed item

A note is an editorial entry, not a floating card. Use a horizontal rule between entries, with optional subtle margin numbering. Header: 36–40px avatar, display name, handle if needed, timestamp and overflow menu. Body: plain text with preserved paragraph breaks, optional title and attachments. Footer: Appreciate, Reply, Save; use accessible labels and optional counts. A filled stamp-like icon can indicate appreciation, but retain the familiar action name. Overflow menu includes only authorized actions.

Images: preserve aspect ratio, constrain width, reserve dimensions to prevent layout shift, lazy-load below the fold. Use a simple photograph border sparingly. Provide alt text support. Multi-image posts use a responsive grid; tapping opens an accessible viewer. Never crop meaningful content without an option to view the original.

### Composer

A blank sheet with a subtle ruled baseline and prompt: “What’s on your mind?” Include multiline input, optional title if supported, attachment picker, alt text editor, visibility selector if supported, and Publish button. Show upload progress, validation and recoverable errors. Preserve draft on failed submission. Disable duplicate submissions; do not silently discard unsaved text. Character limits must come from actual product/API constraints.

### Comments

Render as margin notes beneath the original entry, using a fine vertical rule and modest indentation. Keep text readable on mobile; cap visual nesting at two levels and link deeper threads if supported. Reply targets must be clear. Provide timestamps, edit/delete where authorized and reporting where available.

### Profile

A notebook cover: avatar, display name, handle, short bio, optional cover illustration, follow button and relevant counts. Below, show tabs for Notes and other public content supported by the API. Personal expression can come from an optional accent or cover, not arbitrary CSS or HTML. Private bookmarks must never appear on public profiles.

### Search, bookmarks and activity

Search resembles an index: input, Notes/People filters, clear results and empty states. Bookmarks resemble clipped pages, using the same Note component. Activity is a chronological list with readable descriptions and explicit unread indicators. Avoid gamification and engagement-pressure copy.

### Shared controls

Buttons: primary ink or vermilion fill with high-contrast text; secondary outlined; tertiary text. Minimum 44px touch targets. Inputs use thin visible borders, persistent labels and inline errors. Dialogs use a simple paper surface, focus trap, Escape dismissal where safe and focus restoration. Icons are consistent 20–24px line icons; avoid emoji as the sole functional label.

## 7. Interaction and state rules

- Chronological feed by default; use explicit pagination or Load more rather than endless scroll. Preserve position when returning from detail.
- Appreciation and bookmarks may update optimistically, but roll back and explain on failure. Prevent duplicate requests.
- Show quiet skeletons for initial loading, a retry action for failures, and meaningful empty states (e.g. “Your notebook is empty. Write your first note.”).
- Distinguish loading, empty, unauthorized, not found, offline and server-error states.
- Confirm destructive actions; offer undo when backend semantics permit.
- Do not add fake counts, fabricated content, nonfunctional buttons or simulated success in production.
- Motion: 120–180ms opacity/color transitions; respect prefers-reduced-motion. No scroll hijacking or mandatory animation.

## 8. Accessibility, privacy and safety

Target WCAG 2.2 AA: semantic landmarks, heading hierarchy, keyboard navigation, visible focus, 4.5:1 normal-text contrast, accessible names, live status announcements and reduced motion. Do not rely on color or handwriting to convey meaning. Test 200% zoom and narrow screens. Use native controls where possible.

Render user-generated content as text or sanitized supported markup; never inject arbitrary HTML. Authorization belongs on the server. Respect post visibility, block/mute and reporting capabilities if available. Do not expose private content through search, previews or caches. Do not invent backend privacy guarantees; flag missing capabilities before exposing related UI.

## 9. Engineering guidance for agents

Framework-agnostic: use the existing project stack, routing, API client and authentication. Inspect repository conventions and API contracts before implementing. Do not introduce a new framework or component library without approval.

Suggested component boundaries: AppShell, NotebookNav, NoteList, Note, NoteComposer, AttachmentGrid, CommentThread, ProfileHeader, ActivityItem, EmptyState, ErrorState, Button, IconButton, TextField and Dialog. Share tokens and primitives; avoid duplicated styling. Keep presentation separate from API adapters and server state. Use typed models where the stack supports them. Never assume endpoint names or payload shapes from this guide.

Performance: avoid canvas/WebGL for the notebook metaphor; use CSS, semantic HTML and small SVG accents. Prefer responsive images, lazy loading, stable dimensions and limited font weights. Do not load decorative texture assets if CSS can achieve the effect. Optional dark mode is deferred until a complete accessible palette is defined.

## 10. Implementation sequence

1. Inspect existing API, routes and UI; document supported features and gaps.
2. Implement tokens, typography, controls and responsive shell.
3. Implement feed and note component using realistic development fixtures, then integrate actual API.
4. Implement composer, note detail and comments.
5. Implement profiles, following, search, bookmarks and activity as supported.
6. Add loading/error/empty states, accessibility, responsive and integration tests.
7. Review visual consistency; remove unused decoration and fixtures from production.

## 11. Acceptance checklist

- [ ] The interface reads as a calm personal notebook, not a generic card dashboard.
- [ ] Feed, composer, note detail and profile share consistent typography and tokens.
- [ ] Layout works at 320, 390, 768, 1024 and 1440px without horizontal overflow.
- [ ] Keyboard users can reach and operate every visible action.
- [ ] Text contrast, focus indicators, image alternatives and reduced motion are verified.
- [ ] Loading, empty, error, long text and missing image cases are tested.
- [ ] Failed writes preserve user input and show actionable feedback.
- [ ] All visible production actions work with real backend capabilities.
- [ ] Private content and authorization boundaries are respected.
- [ ] No unnecessary dependencies, animations or decorative complexity.

## 12. Design decision policy

When this guide conflicts with an existing API or accessibility requirement, preserve correctness and accessibility first, then adapt the visual treatment. Treat exact layout dimensions, typography choices and route names as defaults rather than immutable requirements. Ask before changing product scope, privacy semantics or architecture. Record significant design deviations and reasons in the repository.

The guiding question: does this feature make the experience feel more like a meaningful exchange between people, or merely more like another social media platform?
