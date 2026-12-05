# atmo.social

A social client for the Atmosphere, written in Svelte 5 with
[Atmo Kit](https://github.com/flo-bit/atmo-kit). It talks to the Bluesky AppView and chat
service directly from the browser. Its only server part is two endpoints on its Worker, which
read mini-app cards and pass post photos through for 3D photos (`src/worker/`, see
[Mini-apps](#mini-apps) and [3D photos](#3d-photos)).

## What it covers

- Home with pinned feed tabs and Following-feed preferences
- Posts with images, video, link cards, quotes and record cards; likes, reposts, quotes,
  replies, saves, sharing, thread muting, hiding, pinning, deleting and reporting; replies
  written under the post they answer on wide screens; a thread's author can hide a reply for
  everyone, and an author can take their post out of someone's quote of it
- Markdown in post text (bold, italic, strikethrough, links, lists, quotes, code), and spoilers
  written `||like this||`, shown covered until clicked. A spoiler is saved in ROT18 (ROT13 for
  letters, ROT5 for digits) under parfait's `social.parfait.richtext.facet#spoiler` facet, so
  other apps show scrambled text and parfait shows it as a spoiler (`src/lib/spoiler.ts`)
- Translation in place, by the browser's own on-device translator (Chrome and Edge), for posts,
  replies and quoted posts not in the reader's languages: the browser's, and the post languages
  chosen in settings. The post's `langs` decide; without them (or with several), the browser's
  language detector, when its model is already on the device. A quiet Translate under the post
  (and in its menu) puts the translation in its place, with "Translated from …" and Show
  original. Mentions, links, tags and code are kept as written and spoilers stay covered
  (`src/lib/translation/`). Translations are kept in memory for the session, per post, version
  and language. Where the browser has no translator, or a language pair fails, Translate opens
  Google Translate in a new tab
- Mini-apps posted from mu (DASL web tiles) played inside the post, in place or over the page;
  see [Mini-apps](#mini-apps)
- Threads with ancestors and replies nested under the post they answer (indented only where a
  post is answered more than once), foldable branches, reply sorting, a linear view that can be
  chosen per thread, further replies loaded in place, and an author's own thread read as one post
- Composer with threads, mentions, links, tags, up to ten images (gallery beyond four) with
  descriptions, video with captions, GIFs, emoji, link previews, quotes, post languages,
  reply and quote rules with saved defaults, content warnings, drafts, and drag, drop and paste
- Profiles with tabs, follow/mute/block, list membership, editing and messaging, notifications
  for a followed account's posts where it allows them, and a preview card when the mouse rests
  on a name, picture or mention
- Touch gestures on small screens: swipe right anywhere on the page to open the menu and left
  to close it (it is also behind the menu button in the top bar of top-level pages); on a page
  with a back button the same swipe goes back instead; pull a page
  down from its top to refresh the lists and thread on it, and pull a photo down to close it
- Keyboard shortcuts: J/K between posts, L, R, T, Q and B on the one in focus, N for a new post,
  / for search, ? for the list
- Pasting a DID, an `at://` URI or a link to Bluesky (or another client with the same paths) anywhere
  outside a text field opens it here
- Photos and videos lose their embedded location, camera and time before upload
  (`src/lib/strip-metadata.ts`), without being re-encoded
- Search (posts, people, feeds) with post filters typed into the query or picked from the list
  under the field (`from:`, `mentions:`, `since:`, `until:`, `lang:`, `domain:`, `has:media`,
  `has:video`, `is:reply`, `#tag`, `-` to exclude), recent searches and accounts opened from search
  (kept on this device, per account), trending topics, hashtags
- Notifications: one row for the people who liked or reposted a post, followed, or joined
  through a starter pack within two days of each other, and for one person's likes of several
  posts; tabs for mentions (replies, mentions, quotes), new followers and post alerts, filtered
  by the service; unread rows marked, new ones loaded while the list is open; settings for each
  kind (from everyone or people you follow, in app, push), the accounts with post alerts, and who
  may get alerts for your posts; see [Notifications](#notifications)
- Feeds (saved, pinned, reordering, discovery) in the Feeds tab of your profile, feed pages, and interaction reports to feeds that accept them
- Lists and moderation lists (create, edit, members, pin, mute/block), starter packs
- Direct messages and group chats with reactions, replies, requests and unread counts; see [Chat](#chat)
- Saved posts, in the Saved tab of your profile, with search across saved, liked, own and reposted posts; appearance, languages, content filters, muted words, muted/blocked accounts
- Moderation labels, mutes, blocks and muted words applied everywhere content is shown; see
  [Replies, quoted posts and cards](#replies-quoted-posts-and-cards)

Signed-out visitors can browse public content; anything that needs an account opens sign-in.

Several accounts can be signed in at once. The account menu lists the others, adds another, and signs out the current one, continuing as a remaining account. The active account is shared by all tabs. Each account keeps its own cache on the device until it is signed out.

Feeds made on this device (sources narrowed by words, media, language and likes) appear as home tabs and under Feeds; they stay in this browser.

A device feed with several sources is a mix: up to ten feeds, lists, accounts or searches, each keeping its own order and taking turns in proportion to its weight (a source's share is its weight over the sum of all; `src/lib/blend.ts`). **Feeds → New mix** starts one from the pinned feeds, and its page (`/feeds/<id>`) has a slider for each source, with its share shown beside it. Posts in a mix name their source beside the time. A mix can be put first on Home.

Pages made on this device are stacks of preset sections (hero, text, links, profile, posts, events as cards, calendar or map, people, and records of any kind) with their live data declared, not coded. Custom pages are switched off for now (`PAGES_ENABLED` in `src/lib/pages/enabled.ts`): nothing links to them and `/pages` shows the not-found page (in the browser; the static host still answers 200, as for every route). Pages already made on a device stay in its storage until **Reset**. Switched on, they are listed under Pages and can be shown without the app's navigation. The format follows the atmo.page drafts: `src/lib/sites/types.ts` describes it, `sources.ts` reads what sections declare, and the blocks in `blocks/` only draw what they are given.

Other Atmosphere apps are shown inside this one. Each is a folder under `src/lib/apps/` whose `index.ts` exports an `AtmoApp` (`types.ts`), listed in `src/lib/apps/index.ts`. An app fills in only the places it appears in: links in posts shown as its content (always on, matched by host), a page of its own in the navigation (an ordinary route, e.g. `src/routes/events/`), and sections on profiles, where a switcher above the tabs chooses between Bluesky and each app the account has records in (none, no switcher). To know which, a profile asks the account's own server for its record collections (one request to the DID directory and one to the server, cached per account), unless every app is switched off. Every app is on unless switched off under **Settings → Apps**, a choice kept on this device and shared between its open tabs. Apps with a page are listed in the sidebar after Messages (after Search for a reader signed out); on a short window the sidebar scrolls. On a phone they are only in the menu (the menu button in the top bar, or a swipe to the right), never in the bottom bar, which keeps its fixed entries. Events (read from atmo.rsvp's public index) fill in all three; Grain galleries only profiles (a grid of covers as on atmo.pics, each opening the gallery's photos in the photo viewer), put together from the account's repository because Grain's API cannot be read from a browser; Tangled snippets only the link embed; Blog (standard.site publications and posts) fills in all three, see [Blog](#blog). Streamplace fills in all three: **Live** (`/live`) lists who is live now, most watched first, refreshed every half minute while open, and recent videos; a channel (`/profile/<actor>/live`) has the player and its chat beside it, read-only when signed out. On a phone the channel fits the screen: the player on top (two fifths of the room at most), the chat in what is left and its message box at the bottom edge, above the keyboard when that is open (the page takes its height from the visual viewport and is no taller, `fit.ts`); on a phone held on its side the chat stands beside the player; the phone's bottom bar and the New post button are not shown there, as in a conversation; a video plays at `/profile/<actor>/video/<rkey>`, on a phone without the New post button over it. Links to a stream.place channel or video become a card that plays in place after a click. The card asks stream.place nothing until it is near the screen, and before a click shows only the stream's stored picture from the Bluesky CDN, not the node's live frame. On a profile, an account that is live now gets a Live link above its tabs, and its videos are under Streamplace. Only one stream plays at a time. Chat messages (`place.stream.chat.message`) are written with the app's own sign-in, which `transition:generic` already covers. A streamer banning someone from their chat writes an ordinary block (`app.bsky.graph.block`), so it blocks that account everywhere; the chat asks first. Blocks, mutes and labels apply to streams, videos and chat as they do to posts, and a stream link in a post whose media is covered shows no picture and nothing to play. Mini-apps fill in profiles and have a page, the reader's library (`/apps`): see [Mini-apps](#mini-apps).

Custom pages written as code, also switched off, are routes under `src/routes/pages/<slug>/`, each naming itself in its `+page.ts`. They are built from `src/lib/pages/`: a page frame, sections, cards, headline numbers, an activity grid, bar and line charts, a loader with shared states, and helpers that read and count an account's records.

A copy of the signed-in account's whole repository is kept in the browser (`src/lib/state/repo.svelte.ts`): one download from the Hubble mirror in its compact STAR-lite form, read by `src/lib/repo/star-lite.ts`, fetched shortly after the app starts and refreshed in the background when the mirror has a newer revision. `accountRepo(actor)` gives any account's records by collection; other accounts are fetched on demand and held for the session.

**Saved** is a tab of the reader's own profile, next to Likes (`SavedPosts.svelte`; `/saved` redirects there, with the search an old link carried). Its search is in the profile's address (`?q=`, `?in=`), so a reload or a link keeps it, and the tab remembers it while the app is open. It lists the saved posts and searches the signed-in account's saved, liked, own and reposted posts on this device (a search offers the four to look in), with the same filters as Search (`from:`, `has:`, `since:`, `domain:`, `#tag`, quoted phrases, `-` to exclude). A worker (`src/lib/library/`) keeps a small searchable copy of each post in IndexedDB: likes, posts and reposts are listed from the repository copy, saved posts from the account, and their content is fetched in the background from the public API, most recent first, starting shortly after sign-in. One tab fetches at a time; it waits on a data-saver connection until Saved is opened. Results are shown at once from the copy of each post kept here, then replaced by the posts as they are now, so counts and moderation catch up a moment later; posts that no longer exist drop out. Saved can also exclude media (`-has:media`, `-has:video`), which the network search cannot. Each signed-in account has its own copy, kept while switching between accounts; it is removed when that account signs out, and by Reset. `src/lib/state/library.svelte.ts` is the page's side of it.

**Settings → Reset** clears this device’s custom feeds and pages, appearance and other local settings, cached repository/content data, and draft attachments, then reloads Home. It preserves OAuth/sign-in storage and does not change account-synced preferences, posts, or saved draft text. Draft attachments cannot be recovered by this reset. When hosted by Atmo Social Live, the same confirmation also resets saved and unsaved source edits and editor history to the latest app baseline.

Not included: image cropping, sending push notifications, labeler subscriptions,
starter-pack creation, and account management (handle, email, app passwords).

## Development

Node 24 and pnpm.

```sh
pnpm install
pnpm dev
```

Open the printed `http://127.0.0.1:5173` address, not `localhost`: sign-in uses a loopback
OAuth client, which requires the literal IP. Set `PORT` to use another port.

```sh
pnpm check        # types
pnpm lint         # prettier + eslint
pnpm test         # unit tests
pnpm test:theme   # appearance browser test against a running app (BASE_URL overrides :5173)
pnpm test:reset   # mocked desktop/mobile reset tests against pnpm dev; no real account
pnpm test:interactions # mocked browser tests against pnpm dev; BASE_URL overrides :5173
pnpm test:notifications # the notifications screens, same way, with a busy fixture account
pnpm test:accounts # account switching across two tabs against pnpm dev; fixture logins, mocked network
pnpm test:streamplace # signed-in Streamplace chat against pnpm dev; fixture login, mocked network
pnpm test:blog     # the blog app's moderation gates and lists against pnpm dev; mocked network
pnpm test:tiles    # the mini-apps library, Trending, Top and New, install buttons and the Saved tab, same way
pnpm test:chat     # chat against pnpm dev and a pretend chat service that checks every request
                   # against the lexicons; no real account. About five minutes.
pnpm build        # static build in build/
pnpm test:smoke   # signed-out browser test against a running app (default :5173),
                  # using the live public network: `pnpm test:smoke http://127.0.0.1:5173`
```

To work on [Atmo Kit](https://github.com/flo-bit/atmo-kit) and this app together, build the kit
(`pnpm prepack` in its checkout, or `pnpm exec svelte-package --watch`) and link it:

```sh
pnpm kit:local     # use ../../00-atmo-kit/kit, or the checkout in ATMO_KIT_PATH
pnpm kit:registry  # back to the published kit
```

The OAuth library works the same way, after `pnpm build` in its checkout:

```sh
pnpm oauth:local     # use ../../04-svelte-atproto/svelte-atproto-oauth, or SVELTE_ATPROTO_OAUTH_PATH
pnpm oauth:registry  # back to the published library
```

Local mode only relinks `node_modules`; `package.json` and the lockfile stay on the published
version. Restart the dev server after switching.

Appearance follows the system by default. Choose Light or Dark to override it, and
Dim or Dark under **Dark theme** for the dark palette. Dark uses a pure-black page
background and is the default; Dim keeps the selected neutral palette. Preferences
are saved on this device and applied before first paint.

## Deployment

The build is a static single-page app. Serve `build/` from the site root with `index.html`
as the fallback for unknown paths, and `/api/*` from the Worker in `src/worker/` (two routes,
`/api/tile-card` and `/api/image`, which need no bindings or secrets). Without it the app works,
mini-apps named in articles, chat and descriptions stay links, and 3D photos fail with a note. `pnpm dev` answers the same routes.

Set the public origin at build time; it becomes the OAuth client ID and redirect URI in
the prerendered `/oauth-client-metadata.json`:

```sh
VITE_ORIGIN=https://social.example.com pnpm build
```

| Variable                | Purpose                                                            |
| ----------------------- | ------------------------------------------------------------------ |
| `VITE_ORIGIN`           | Public origin, no trailing slash. Required for sign-in.            |
| `VITE_REPORT_EMAIL`     | Optional mailbox offered as a fallback in report dialogs           |
| `VITE_TILE_LOAD_DOMAIN` | Optional loading server for mini-apps; `load.webtil.es` unless set |

Sessions, including tokens, are kept in the browser's storage, so the origin must be
protected against script injection. The app requests the `atproto`, `transition:generic`
and `transition:chat.bsky` scopes.

### atmo.social

Production is the Cloudflare Worker `atmo-social` (see `wrangler.jsonc`) on the
`atmo.social` custom domain: the build's files, and the Worker's script (`src/worker/index.ts`)
only for `/api/*` (`run_worker_first`). Card answers are kept in Cloudflare's cache. Workers
Builds deploys every push to `master` with:

| Setting       | Value                                        |
| ------------- | -------------------------------------------- |
| Build command | `VITE_ORIGIN=https://atmo.social pnpm build` |
| Deploy        | `pnpm exec wrangler deploy`                  |

To deploy by hand:

```sh
VITE_ORIGIN=https://atmo.social pnpm build && pnpm exec wrangler deploy
```

## Installable app (PWA)

Use your browser’s **Install app** action, or **Share → Add to Home Screen** in Safari
on iPhone/iPad. Installation requires HTTPS (loopback addresses work for development).
The app opens standalone and includes blue sketchy-cloud favicons, Apple touch icons,
and regular and maskable home-screen icons. Search, Notifications and Messages are
available as app shortcuts where supported.

The production service worker stores only public build files (code, styles, fonts and
icons), and only as they are used: the page and icons at install, everything else the first
time a screen needs it. Rarely used parts, such as event pages and their map, are not
downloaded until opened. Screens that have been opened once reopen offline, including by
deep link; one that was never opened needs a connection. Existing per-account content
caching is unchanged; this is not a full offline client. New content, uncached media,
sign-in, posting and messages require a connection; writes are not queued. An offline
notice explains this.
API responses, OAuth metadata and navigation URLs/query strings are not cached by the
service worker. Push notifications are not implemented.

Updates install in the background and activate after all open app tabs/windows close,
so running tabs keep their matching code. Serve `service-worker.js` and `index.html`
with revalidation, not immutable caching (Cloudflare rules are in `static/_headers`).
Keep the SPA fallback for deep links and serve `site.webmanifest` as a web manifest or JSON.
No new environment variables or server bindings are required.

Every page shares one link preview image, `static/og.png`, drawn by `scripts/generate-og.mjs`.
Its absolute URL (`https://atmo.social/og.png`) is set in `src/app.html`; change it there when
deploying to another origin.

```sh
pnpm icons:generate  # regenerate committed assets from @sketchyicons/svelte's Cloud
pnpm og:generate     # regenerate static/og.png, the link preview image
pnpm test:icons      # geometry, colors, dimensions, ICO and maskable safe area
pnpm build
pnpm preview --host 127.0.0.1
# In another terminal; production build required, not the dev server:
pnpm test:pwa       # installation eligibility, offline reopening, lazy caching, cache privacy
```

`src/service-worker/` has its own worker TypeScript configuration, checked by `pnpm check`.
For browser testing of online/offline state, use a separate browser profile or unregister
the worker in DevTools when needed; ordinary development does not register it.

## Speed

Screens render from cache first and refresh in the background.

- `src/lib/state/query.svelte.ts` is the request cache: shared in-flight requests,
  stale-while-revalidate, prefetching, and seeding from views already on screen.
- `src/lib/state/pager.svelte.ts` keeps paginated lists alive across navigation.
- `src/lib/state/persist.ts` stores the first page of the main lists, small lookups and the
  account's preferences in IndexedDB (per account, three days, wiped on sign-out), so a
  reload starts with content while the login is restored.
- `src/lib/prefetch.ts` loads destinations on hover, focus and touch, follows links on
  mouse press, loads the threads of posts being read, and warms the main tabs after start.
  It backs off when the browser asks to save data.

- Screen code is loaded once, in idle time after start (`warmCode` in `src/lib/prefetch.ts`),
  not by the router's eager preloading, which walks every link in the document after each
  navigation and takes hundreds of milliseconds with a long feed kept under the page.
- Post lists build the rows that fit the screen first and the rest a frame later.

### Interaction behavior

- Home stays mounted while opening other screens. The last three visited pinned feeds keep
  their rendered rows; hidden feeds do not paginate. Account changes remount Home.
- Threads reuse the focused post from the feed. Late ancestors and their media preserve
  its screen position, and short requests do not flash a spinner.
- Profile tabs are remembered per viewer/profile for the current app session. Opening a
  post and going Back restores the selected tab and scroll position.
- Feed rows retain measured heights while the browser skips offscreen layout. Their DOM
  and images stay available for fast Back navigation, keyboard focus and find-in-page.
  Moderation decisions are shared across contexts and invalidated with preferences.
- The composer/editor loads in the background after sign-in, not on the first Compose click.
- Plain, single text posts and replies appear immediately and finish publishing in the
  background. Media, quotes, multi-post threads and extra permission writes keep the
  explicit progress flow. Failed posts keep their text with Retry/Discard on Home (and in
  their thread for replies). Retry checks the original record key to avoid duplicate posts
  after a lost response. Saved drafts are deleted only after confirmation.
- Messages appear immediately, clear the input and send in order. Failed bubbles remain
  in the conversation across navigation with an explicit Retry/Discard. A delivery failure
  can mean a lost acknowledgment, so check the conversation before retrying a message;
  the chat API does not provide a client-controlled idempotency key.

Pending/failed sends are **memory-only**. They survive in-app navigation but not a reload,
tab closure or sign-out. Without a connection a message waits; see [Chat](#chat). The browser warns before leaving
with unconfirmed sends where supported. There are no automatic retries, new credentials,
server bindings or shared caches for this work.

`pnpm test:interactions` uses a local dev server, injected fixture session state, mocked API
responses and no real account/remote writes. It covers delayed thread arrival, retained
Home DOM and scroll, 300-post mobile feeds, profile-tab restoration, queued/failed messages
and immediate replies. Unit tests cover delivery order, retry/acknowledgment handling,
account changes, reply counts and moderation-cache invalidation. These are not live OAuth
or real-PDS write verification.

## Chat

Chat is Bluesky's (`chat.bsky.*`). `src/lib/chat/` holds it; `src/lib/chat.ts` is what the rest
of the app imports.

- **One poller** (`store.svelte.ts`, `poller.ts`, `feed.ts`) reads `chat.bsky.convo.getLog` from
  its cursor, one request per poll, at the official app's pace: every 4 s with a conversation
  open, 30 s on the list, 60 s elsewhere. Not at all in a hidden tab or offline; at once on
  return and on reconnect, with window focus counting at most once in two seconds. After a
  failure it waits twice as long each time, up to a minute, and after a 429 for as long as
  `Retry-After` says.
- **One tab reads the log** (`tabs.ts`): the showing tabs of an account share a Web Lock, the
  holder polls at the pace of the most demanding of them and passes what it finds to the others
  over a `BroadcastChannel`. A hidden tab gives the lock up. Without Web Locks each showing tab
  polls for itself.
- **The cursor** is never sent empty. If the service names none, the place is taken from the
  newest event or conversation seen. If it refuses one (a 4xx), the place is found again and
  everything on screen is read afresh.
- **Resync.** The lists and the open conversation are read afresh every five minutes while
  showing, after two minutes without a poll, and whenever the place in the log was lost. A
  fetched list is taken as the server gives it, so this also repairs anything the log left out
  or that was ordered wrongly.
- **`log.ts`** is the pure part: what each event does to the two conversation lists and to a
  conversation's messages. An event no newer than the conversation it concerns is already part
  of it and is skipped.
- **Unread.** A conversation is marked read, here at once and on the server (again with every
  poll until it has taken it), only while it is looked at: open, scrolled to its newest
  message, in a window that has focus. Otherwise new messages are announced by a button and
  read when you get to them. The navigation count has one source: the loaded list of chats,
  counting those not muted or locked with something unread. The server's own count is asked
  for once, for the moment before that list has loaded.
- **Sending.** Messages written offline wait and go out on reconnect, unless they waited more
  than ten minutes: then they need a tap. A send whose answer was lost shows "Delivery
  unconfirmed"; if the message turns up in the conversation it counts as sent, and Retry looks
  there first, so it is not sent twice.
- **Blocks and invites.** In a group, messages and quoted messages from accounts you block, or
  that block you, are replaced by a line saying so. An invite card asks before joining, with
  the group's name and size, and has no button inside a message request.
- **Reactions** (`reactions.svelte.ts`) show at once and roll back with a notice if saving
  fails. An account can put five on a message. The quick row opens from the button beside a
  message, from its menu, or by pressing and holding the bubble; the full picker is behind
  its last button.
- **Groups**: name and member count in the header, the sender's name and picture on each run
  of messages, lines for joins, leaves, renames and locks, and a member list. A group's admin
  can rename it, add and remove people, answer requests to join, switch the invite link and
  lock the chat; anyone can leave. Members' handles typed with `@` become mentions.

Not included: sending posts or invite links as messages, choosing who may use an invite link
(it is made as "anyone, with approval"), reporting messages, and typing or read receipts, which
the service does not have. A message cannot be edited or deleted for everyone, only hidden for
yourself. Only a group's creator is its admin; the role cannot be passed on.

## Link embeds

Links to known kinds of records are shown as richer embeds instead of a link card. They
are matched on the URL alone, so they work for posts made from any client, and each one
is loaded only when it first appears.

- **Events**: atmo.rsvp event links show date, place and attendees, with RSVP buttons. The card
  opens the event's page.
- **Tangled strings**: shared code snippets, syntax-highlighted.

Outside posts (in blog articles, stream chat, and wherever Kit draws text) a link on its own
line is shown the same way, from one list (`appLinkEmbeds` in `src/lib/embeds/`, which the
layout also sets for Kit with `setLinkEmbeds`): the apps' embeds, then posts and profiles,
then Kit's YouTube and GIF players.

- **Posts**: a link to a post on Bluesky or a client with the same paths, or a post's at-URI
  alone on a line, is the card a quoted post has everywhere in this app (`QuoteCard`), under
  the reader's moderation. A click opens the thread page here, in the same tab; with Ctrl or
  ⌘, in a new tab of this app. Kit's own post card, which opens the other site in a new tab,
  is not used.
- **Profiles**: a small card that opens the profile here.
- A card reads its post or profile when it comes near the screen.

Every other link to a page this app has too (profiles, posts, feeds, lists, starter packs,
hashtags and search on Bluesky and the clients with its paths, `localHref`) opens here, in the
same tab, wherever it was drawn: such a link is rewritten to the app's path when it is pointed
at, focused, touched or clicked (`navigateOnIntent` in `src/lib/prefetch.ts`). Links to
anything else open as ordinary external links.

To add an app's embed, create a folder in `src/lib/apps/` whose `index.ts` exports an
`AtmoApp` with `linkEmbeds` (a URL matcher plus a lazily imported component that receives
`LinkEmbedProps`), and list it in `src/lib/apps/index.ts`. If the content cannot be loaded,
the component renders its `fallback` and the ordinary link card is shown.

Post text also renders `inline code` and fenced code blocks, highlighted with
highlight.js grammars (`src/lib/code/`, `CodeBlock.svelte`).

## Replies, quoted posts and cards

What the reader's moderation does to a post shown under or inside something else, as in
Bluesky's own app (`shutOut`, `replyUi` and `profileListed` in `src/lib/moderation.ts`). The
moderation library filters nothing for a post opened on its own page, so these ask what a list
would do.

- **Replies**, on a thread page and under a blog post (`ReplyTree`): a reply by an account
  blocked either way, one hidden by a label (moderators' `!hide`, `!no-unauthenticated` when
  signed out, adult content while that is off, a label the reader set to hide) is not there,
  with everything under it. A reply by a muted account, one with a muted word, one under a
  label that warns and one the reader hid are there, covered, with Show; nothing of a covered
  reply is drawn or requested before the click. The post a thread page was opened for, and
  the posts above it, are shown as before: a muted account's is marked, not covered.
- **Quoted posts**, and posts linked in articles and chat (`QuoteCard`): a post there is no
  way to show has its reason and no Show, and a press on its cover opens nothing.
- **Profile cards** in articles and chat: only for an account a list of accounts would show
  as it is. A blocked, muted or labelled account's link stays a link, and none of its
  pictures are asked for. A profile's banner is got ready ahead only when the profile page
  would show it.
- A block or mute made in this session counts at once in all of these (`currentAuthor`).

## Mini-apps

A post made on mu can carry a mini-app, a [DASL web tile](https://dasl.ing/tiles.html): an
ordinary link card whose record also points at the tile (`embed.external.tile`, the at-URI and
CID of an `ing.dasl.masl` record). The app view leaves that field out of its view of the card,
so it is read from the post record (`tilePointer` in `src/lib/apps/tiles/index.ts`). Such a post
shows a tile card in place of the link card: picture, name, description, "Mini-app by @author"
and a play button. Other link cards are unchanged.

The card, the player and their rules are Atmo Kit's `TilePlayer` (`@atmo-dev/kit/tiles`; its
guide has the security model). This app adds the pointer, the author and moderation
(`TileEmbed.svelte`):

- Nothing of a mini-app is fetched or run before the play button is pressed, anywhere,
  signed in or out.
- Anyone's mini-app can run. A pointer is accepted only if it names its author by DID, and
  that DID is the one looked up, moderated, named on the card and loaded.
- A running mini-app sits inside a border, under a bar that names its author (linking to the
  profile) and has a stop button. It opens in the post, or over the page when its manifest says
  it needs more room than the column has; the bar's expand button moves it between the two
  without restarting it. Escape and Back close the one over the page.
- Its files come from the author's PDS, checked against their CIDs by `@dasl/tile-loader`, and
  it runs on a throwaway origin of the loading server (`TILE_LOAD_DOMAIN`, DASL's public
  `load.webtil.es`), which lets it reach nothing else. There is no proxy. If that server is
  down, cards still show and Play ends in "The mini-app service is not answering."
- A link out of a mini-app only opens after a click inside it and a prompt showing the address.
- At most two run at once (`TILE_MAX_RUNNING`); a third stops the one longest out of view. One
  scrolled out of view for three seconds stops, and so does every one when the page changes.
- Moderation goes by the mini-app's **author** as well as the post (`tileVerdict`): a blocked,
  blocking or muted author's mini-app cannot be started, nor one whose account labels hide its
  content; labels that warn, and the post's own content warning, have to be clicked through
  first. Until the author's profile has loaded, or if it cannot be had, nothing plays.
- Play starts a mini-app at once in every browser, with no warning first. In Firefox and Safari
  a mini-app can still reach servers its author chose (for example over WebRTC). Where mini-apps
  cannot run at all (third-party storage blocked, an old browser) the card says so.

In a blog post, a line that is nothing but a mini-app's at-URI
(`at://<did>/ing.dasl.masl/<rkey>`) is shown as its card and plays in place, as on atmo.blog.
In a stream's chat, a video's description and a stream's title, a mini-app's at-URI is a small
card instead: one row with its picture, name and author, which opens the mini-app over the
page; the stream keeps playing underneath. A chat message gets a card for each mini-app it
names, three at most. All of them are Kit's `tileLinkEmbed` (`line.ts`, `TileLink.svelte`;
an `AtmoApp` link embed matched with Kit's `matchAtUri`), on the same host as a card in a post.

- Only a DID is accepted; a handle stays text, and so does an at-URI inside a sentence of an
  article.
- **The card comes from this app's Worker** (`/api/tile-card`, `src/worker/tile-card.ts`), which
  reads the tile's record with Kit's `loadTileCard` and keeps the answer in Cloudflare's cache;
  the picture comes from the image CDN. The reader's browser never asks the author's DID host or
  server for it: in a live chat every viewer would ask the moment a message arrives, and anyone
  chatting from their own server could log every viewer's address.
- **Nothing of a mini-app is shown or asked for before the moderation of both the person who
  wrote the link and the mini-app's author is known** (`accounts.svelte.ts`, Kit's `verdict` with
  `by`): the chat sender as the chat's own check found them (`moderateChat`), a video's or
  stream's author, an article's author (already checked before the article shows). Until then an
  article keeps the line as written, and a chat or description keeps the card's room, empty, so
  nothing moves when it comes. A lookup that failed, labels that hide, a block or a mute: the
  link as written. A label that warns: a covered card with the reason and Show. A chat message
  hidden by the chat's moderation takes its card with it.
- A mini-app that is gone, a card that could not be had, and (for the small card) a browser that
  cannot run mini-apps: the link as written.
- This is for posts written on atmo.blog (Markdown). Posts from other apps (Leaflet, pckt,
  Offprint) have no block that names a mini-app, and none is made up: an at-URI in their text
  stays text.

An account's own mini-apps are also listed on its profile, under **Mini-apps** (an `AtmoApp`
profile section, `src/lib/apps/tiles/profile.ts`), for accounts that have `ing.dasl.masl`
records. Each card is the same player with the same moderation, and opens over the page.

- The cards are made from the records themselves, read from the account's server in one
  listing (eight seconds an answer, then "These mini-apps could not be loaded" with Try
  again; pulling the page down reads it again). At most the newest 500 records are read.
- A card has the name, the description, and the first screenshot or icon through the image
  CDN, chosen as Kit's `loadTileCard` chooses it. A picture is asked for when its card comes
  near the window. A mini-app without a picture has a compact card with no picture box.
- They are in the server's order, newest first. A record that Play would refuse (another
  `$type`, no start page) has no card. A mini-app published again, with the same start page
  under the same name, is listed once, as its newest record.
- No picture is asked for or shown before the author's moderation is known (`tilePicture`),
  in posts and here, and none when the author cannot be looked up. In a post, the picture's
  room is kept empty while the author is looked up, so the card does not grow when the
  picture comes; if the answer is that there is none, the card takes its smaller size. On a profile the page has
  already read the account, so its cards are moderated from the start, without a second lookup.
- Nothing else of a mini-app is fetched before Play.

### Installing, and the library

A mini-app can be installed, which keeps it at hand outside the post it came in. An install is
an `ing.dasl.install` record in the reader's own repository ([Installing Tiles](https://dasl.ing/install.html)),
the one mu writes, so both apps show the same library:

```json
{
	"$type": "ing.dasl.install",
	"subject": {
		"uri": "at://did:plc:izttpdp3l6vss5crelt5kcux/ing.dasl.masl/muni-apps-announce",
		"cid": "bafyreicm2beeameqw6kxk23k2ycbcnxl5nquiomhldr6b6l4sn4n5tmwsi"
	},
	"createdAt": "2026-12-03T09:30:00.000Z"
}
```

The key is a TID the server makes. `subject.uri` names the tile by DID; `subject.cid` is the
tile record's CID when it was installed, read from the author's server at that moment (a post
may point at an older version). Deleting the record uninstalls. The sign-in's
`transition:generic` covers creating and deleting these records, as it does every other record
the app writes. mu only runs mini-apps by accounts its own verifiers verified; this app does
not copy that rule and keeps its moderation by labels, blocks and mutes (`tileVerdict`).

- **One list** (`installs.svelte.ts`, `library.svelte.ts`). The account's install records are
  read once (`listRecords` on its own server, at most 500), when the first install button or
  the library is shown to a signed-in reader, and again for another account. Every button and
  the library read that list; installing and uninstalling edit it in place at once and take
  the edit back, with a notice, if the server refuses. A list that could not be read is asked
  for again by whatever needs it next, but not before a pause (10 seconds, doubling with each
  failure, at most five minutes), however many buttons come on screen meanwhile; opening the
  library, its Try again, a pull down and a press of a button ask at once. A record that does not point at a tile
  by DID is ignored; a tile installed from two devices is listed once and uninstalling deletes
  every record of it. A second press while one is being written does nothing.
- **The install button** (`TileInstallButton.svelte`, which takes a tile pointer) is a download
  icon, and a check in the accent colour once installed; pressing it again uninstalls. It is on
  the card in a post, on the card of a mini-app named by a line of a blog post, on each card of a profile's Mini-apps grid, and in the top bar of a
  mini-app's own page. Kit's player has no place for a button of the app's: on a card the button
  is placed over the line that names the author (found by its top border; at the card's foot if
  it cannot be found), a mini-app running in place has it under it, and one over the page has it
  again once closed. Signed out,
  it opens sign-in. It is left out for a mini-app that may not run, and while the Mini-apps app
  is switched off.
- **Uninstalling asks nothing.** The notice that follows offers **Undo**, which writes the same
  record again under its own key, in the repository of the account it was uninstalled from and
  only while that account is signed in. The notice goes when the account changes or signs out.
- **The library** (`/apps`, "Mini-apps" in the navigation; its **Installed** tab, signed in only) shows the installed mini-apps as
  apps on a phone: icons four across (five where there is room) with the name under each (the
  manifest's `short_name`, else its `name`), latest installed first. The icon is the biggest
  bitmap the manifest declares, a monochrome mask only when there is nothing else, through the
  image CDN. Pressing one opens it; the badge on its corner opens its details: name,
  screenshot, description, author, and Uninstall and Open. The author is named, with their
  picture, only when a list of accounts would show them (as a profile card in a post does):
  nothing of a blocked, muted, hidden or labelled one.
- **A mini-app's own page** (`/profile/<actor>/app/<rkey>`) is the same card and player with no
  post around it, on a wide page, with the install button in its top bar. Opened from the
  library it starts at once; reached any
  other way it waits for Play. The press in the library is taken by the page as it opens, and
  forgotten when the library is left for anywhere else. It works for any mini-app, installed or not.
- **In this order** (`TileView`), for each installed mini-app, and only once its icon is near
  the screen: the author, as the app view answers for this reader (the authors of the icons
  that come near together in one `getProfiles`, 25 a request); then, only if their
  mini-app may run, its record from the author's own server (found through the DID directory);
  then its icon. A blocked, muted, hidden or labelled author's server is not asked and none of
  their pictures is, nor those of an author who could not be looked up. Such a mini-app shows
  as **Unavailable**; its details say why and still offer Uninstall. The same holds on its own
  page. Under a warning that can be clicked through, the library shows the name without the
  icon, and the page covers the picture as a card in a post does.
- Nothing of a mini-app runs before it is opened, and it stops when the page changes.

### Trending, Top and New, from apps.atmo.tools

The Mini-apps page also has **Trending**, **Top** and **New**, for everyone, signed out too
(Trending is then the first tab). They are the public lists of [apps.atmo.tools](https://apps.atmo.tools)
(`tools.atmo.apps.listTrending`, `listPopular` and `listNew`, `store.ts`), asked by the reader's browser (GET,
no cookies, 24 a page, eight seconds an answer) and kept in memory for the session; **Show
more** asks for the next page with the store's cursor. Each row has the icon (else the
screenshot), the name, the author and the number of installs, opens the mini-app's own page
(which waits for Play), and has the install button.

- **Trending** is what accounts installed lately (the count shown is still all installs);
  **Top** is by installs of all time. Trending is asked for when the page opens; when
  nobody installed anything lately the store answers an empty list, and the tab is then
  left out, so Top comes first, rather than an empty list.
- Only what names its mini-app by its author's DID, with that DID as the author, is listed;
  only pictures from Bluesky's image CDN are shown.
- **Nothing of a mini-app** (name, pictures, the author's name) is shown before its author's
  moderation for this reader is known (`entry.ts`): the author is looked up when the row comes
  near the window, through the lookups mini-app cards make (`accounts.svelte.ts`: gathered,
  25 a `getProfiles`, two at a time, paused after a 429), and the reader's label preferences
  have to be in. A blocked, blocking, muted or hidden author's mini-app is left out; one under a
  warning is covered; one whose author could not be looked up stays covered.
- The author is named as the app view names them, not as the store does: their display name
  where a list of accounts would show it, else their handle.
- **The store's covered stubs** (`covered: true`, with `labels`) stay covered: their labels are
  weighed by the reader's settings as if Bluesky's moderation service had put them on the
  account, so explicit adult content (and any adult label while adult content is off) is left
  out, and the rest is covered and named after its label. Nothing is asked to uncover them.
- If apps.atmo.tools is down or limits the reader (60 requests a minute), Trending, Top and New say
  so with Try again; Installed is unaffected.

Not included: posting a mini-app, reporting a mini-app, and labels on the tile record itself.

## Notifications

The list is `app.bsky.notification.listNotifications`, grouped here (`src/lib/notifications/group.ts`):
the service's own grouped list, `getGroupedNotifications`, which Bluesky's app is moving to, is
still marked unstable in its lexicon and is not used. Each page of 50 is grouped, and the posts
its rows show are loaded 25 to a request, in parallel.

- **Rows.** A reply, mention or quote is shown as the post. Everything else is a row: who (two
  names, or one and a count; the arrow lists everyone), what, the post it is about with a small
  picture, and when. A reason this app does not know is shown as "sent you a notification".
  A follow is a plain "followed you": the list does not say who followed first, so following
  someone now is not taken for them following back.
- **Moderation.** A row's preview is under the moderation a feed applies to that post
  (`shownPreview` in `preview.ts`, on the app's `postUi`): a post a feed covers or leaves out
  (a warning, adult content, a muted word, a labelled author) shows the reason in place of its
  words and has no picture, and when the decision cannot be made it stays covered. Post alerts
  with a muted word are left out although the account is followed; an account moderators have
  hidden gets no row, followed or not (`hydrate.ts`).
- **Tabs** pass `reasons` to the service. Follows lists every follower with a follow button.
  A tab that gets three pages in a row without a row stops loading and offers "Load more".
- **Posts that fail to load.** Their rows stay, as plain rows that lead to the post, with
  "Some posts could not be loaded" and "Try again" above the list. Such a page is not marked
  as seen.
- **Seen.** Opening the full list tells the service (`updateSeen`) up to the newest row loaded,
  or ten seconds before the request if that is later, never up to "now": a notification the
  list did not have yet is not marked (`unread.ts`). Rows that were new stay tinted while the
  list is open; coming back to it clears the tint without a request, so the list is where it
  was left. The other tabs mark nothing.
- **New ones.** The unread count is asked for every 30 seconds. With the list open, in any
  tab, a new notification is loaded at once near the top of the page; further down a "New
  notifications" button offers it, and nothing moves or is fetched.
- **Settings** (`/settings/notifications`, also behind the gear on the list) are the service's
  per-kind preferences, read with `getPreferences` and saved one row at a time with
  `putPreferencesV2`. Changes are sent one after the other, each made on the service's last
  answer, so a change that failed is neither on screen nor inside a later request. Push is
  shown because the setting belongs to the account and applies to other apps; this app sends
  none. Message notifications are set by the chat service and are not here.
- **Post alerts.** The bell on a profile (`putActivitySubscription`) appears where the account
  allows it. The accounts are listed under settings, and "Who can get alerts for my posts"
  writes the account's `app.bsky.notification.declaration` record. No record means followers;
  when the record could not be read the setting shows no value and cannot be changed.

`scripts/fixtures/notifications.mjs` is a fixture account with some 130 notifications of every
kind, used by `pnpm test:notifications` and by `node scripts/notifications-shots.mjs <dir>`,
which takes screenshots of these screens at desktop and phone size, light and dark.

## Events

`/profile/{actor}/event/{rkey}` shows an event with Kit's `EventView`: details, attendees,
RSVP, conference timetables and recordings. Events are read from atmo.rsvp's public index (`src/lib/apps/events/`) and
answers are written to the signed-in account's repository. Because this app has no server:

- the index is not told about a new answer (it accepts that only from its own site), so it
  can take a moment to show up elsewhere. Answers given here are remembered for five minutes
  (`src/lib/apps/events/answers.svelte.ts`) and laid over what the index says: on the event's
  page, in event cards in posts, and in the reader's own lists. This memory is per tab: another
  open tab shows the index's answer until the index has caught up
- places given only as an address have no map (Kit looks them up through the host app)
- editing an event and managing talks open atmo.rsvp

The Events page (`/events`) starts with **Upcoming** when signed in: the next three events the
reader is going to, soonest first, above the popular ones. **See all** opens `/events/going`,
with everything they are going to, are interested in, and went to, under three tabs. The index
filters answers by account and status but orders them only by when they were given, and cannot
filter by the event's date, so an account's answers are all read (up to 1000) and ordered on
the device (`answeredEvents` and `byDate` in `src/lib/apps/events/api.ts`). An event is
upcoming until its end; one that names no end is taken to last six hours. Cancelled and
postponed events are left out of Upcoming and of profiles; under Your events they stay,
marked "Cancelled" or "Postponed", so that the reader learns of it. An event whose start is
not a date is listed nowhere.

## Blog

Blog posts in the open standard.site format (`site.standard.publication`,
`site.standard.document`), as written on atmo.blog, Leaflet, pckt, Offprint and others. The
app is `src/lib/apps/blog/`.

- **Reader**: `/profile/{actor}/blog/{rkey}` shows one post with Kit's `ArticleView`: title,
  publication and author, date, cover, text, and a link to the post on its own site. The post
  is always read from its author's own server. Posts written on atmo.blog are Markdown, parsed
  by Kit; posts from other apps are drawn by the `@standard-reader` renderers in the same
  typography (`StandardBody.svelte`, from atmo.blog). Blocks that only work on the post's site
  (polls, raw HTML, embedded HTML) are drawn as nothing, explicitly (`left-out.ts`), and the
  page says so. Code is highlighted and formulas rendered in the browser, loaded only by posts
  that have them; a formula that asks for an enormous length is shown as its source. Images keep their space: sizes come from the record, and uploaded images
  without one are measured as they start loading (`measureImages`).
- **Moderation**: nothing of a post (text, cover, pictures, its publication's icon) is shown,
  and none of its pictures are requested, before its author's moderation is known; a lookup
  that failed counts as not known. The verdict on the account is the one streams use
  (`streamVerdict`), read through `blogVerdict` in `moderation.ts`:
  - blocked or blocking accounts, accounts hidden by moderators, accounts that ask for sign-in
    when signed out, and accounts whose pictures are covered with no way to show them (adult
    content while that is off): a notice, with no Show;
  - an account the app view does not have (taken down, deactivated): "This post is not
    available";
  - a lookup that failed: the error and Try again;
  - muted accounts, and labels that can be clicked through: the reason and one Show for the
    whole post.

  Labels an author puts on their own post or publication go through the same settings as the
  same labels on a Bluesky post (`declaredVerdict`): with adult content off, or signed out, a
  post that labels itself adult has no Show either. Where the address names the author (the
  reader, and cards for atmo.blog and named posts), the author is looked up first, so a
  hidden, blocked or muted author's own server is never asked.

  On a profile, the Blog section follows the same verdict and lists a covered account's posts
  without their covers. A card in a post is the ordinary link card until the linked post's
  author is known and whenever they are hidden, muted or cannot be looked up; with covered
  media (the author's, or the sharing post's own) it has no picture and no icon.

- **Comments** (`Comments.svelte`, `comments.ts`): under a post read here, the replies to the
  Bluesky post that announced it (the document's `bskyPostRef`), as on atmo.blog. They are
  drawn by the thread page's own parts (`ThreadTree`, with `ReplyTree` in
  `src/lib/thread-replies.svelte.ts`, which both pages share), so a reply looks and behaves as
  on a thread page: likes, reposts, replying, moderation, blocked and muted accounts, replies
  the author hid, the reader's sorting and thread view. The thread is read when the reader
  comes near the end of the post, not on open. Signed in, a comment is written under the
  heading (in the composer on a phone) and shows at once; signed out there is one line to sign
  in. The first twenty top-level comments are drawn, then "Show more". "Open thread" leads to
  the thread page. No section when the document names no announcement, when the announcement
  is another account's post, was deleted or is not shown to the reader; a read that failed is
  one line with Try again. A post whose text is not read here keeps the link to its thread.
- **Publications** open here: `/profile/{actor}/publication/{rkey}` shows a publication's
  icon, name, description, author, a link to its own site, and its posts newest first. Its
  name leads there from the reader's byline, blog cards, rows on the Blog page and the
  profile's list. Posts come from the author's own server: its documents are listed newest
  first, every publication's together, so pages of fifty are read until one has a post of
  this publication, at most six a step (`publicationPage`), never the whole collection up
  front. When a step finds none and there are more documents, the list stops with Load more:
  it is not called empty before the collection has been read to its end. The page is under the same moderation as the reader, and nothing is read from the
  author's server before it is known. A publication's own colours are not used: the page
  keeps the app's.
- **Subscribing** (`subscriptions.svelte.ts`, `SubscribeButton.svelte`): a
  `site.standard.graph.subscription` record in the reader's own account, written exactly as
  atmo.blog writes it (`{ $type, publication, createdAt }`, a key the server chooses), under
  the sign-in's `transition:generic`. Whether the reader subscribes is read from their own
  records, that one collection, once per account; atmo.blog asks its index, which this app
  has no access to as the reader. The button changes at once and goes back, with a notice,
  if saving fails; it writes nothing before those records are known and one record however
  often it is clicked. Unsubscribing deletes every record that names the publication, also
  ones another app wrote. Signed out it opens sign-in. atmo.blog's index hears of a record
  made here from the network, not from this app, so its own page can show it a moment later.
- **Subscribed**, a third tab on `/blog` when signed in: the five newest posts of each of the
  thirty publications most recently subscribed to, newest first (`subscribed.ts`). It is
  read when the tab is opened: the authors from the app view first, then one page of
  documents from each author's server, six at a time. A blocked, muted, hidden or
  taken-down author's server is not asked; a publication that cannot be read is skipped.
- **Where a post opens**: **Settings → Content and media → Read blog posts here**, kept on this
  device and on by default (`DEFAULT_OPEN` in `settings.svelte.ts`). This app is a reader, not
  a site: nothing is published or indexed under its address, and the post's own site is one
  click away. Off, posts open on their site. An atmo.blog post's address is its publication's
  plus the document's path (`…/publication/{rkey}/article/{rkey}`).
- **Authors decide first**: an author who chose "Never" on atmo.blog (`inline: 'here'` in
  their `blog.atmo.settings` record) is not shown here: cards and lists lead to their site, and
  the reader shows the title and the link only. The same when the setting cannot be read. The
  setting covers posts made in other apps, as on atmo.blog. atmo.blog's "readers who ask" needs
  sign-in there because a cookie carries it; here the choice is the device setting.
- **Link cards**: a Bluesky link card that names a post is shown as a blog card. Bluesky
  attaches the records a page declares to its card (`associatedRefs`); a document together
  with its publication, both of one account, is a post, on whatever domain (`documentRef`).
  Links without that are matched by address: atmo.blog articles (under either of their
  addresses), Leaflet and Offprint posts (their key is in the path), and pckt posts, whose
  path is looked up in the publication that claims the address (`matchBlogLink`, `findPost`).
  Web pages mirrored as documents without a publication stay ordinary link cards. A card asks
  nothing of anyone until it is near the screen, and a post once found is kept for the session.
- **Blog page**: `/blog` lists Popular and Recent posts through one interface
  (`index-source.ts`). It reads atmo.blog's public index (`blog.atmo.index.document.listHot`
  and `listDiscover`), a listing without the posts' text; a page can be short, and the list
  ends only when no cursor comes back. When the index asks to wait (429 with `Retry-After`)
  the page waits a few seconds once or says so, and asks nothing again before that time. Only
  when the index fails outright does it fall back, for five minutes, to the newest
  recommendations (`site.standard.graph.recommend`) in microcosm's public sample of recent
  records, ranked as atmo.blog ranks them: a few dozen posts, no paging; the list shows what
  has arrived after a moment and adds posts from slower servers below. From either source, a
  post is listed only when the app view answers for its author and nothing stands against
  them: muted, blocked, hidden and labelled authors are left out, as are authors it does not
  return, and posts or accounts under a label atmo.blog keeps out of its own lists. If authors
  cannot be looked up, nothing is listed and the page offers Try again.
- **Profiles**: Posts and Publications, read from the account's own repository, for accounts
  with a publication. Bridged accounts (Bridgy Fed) are not blogs here, anywhere.

**What is requested, and from whom.** Reads go to the author's own server (a host their
account names), Slingshot (identity), Constellation (which publication claims an address),
the Bluesky app view (the author's moderation) and, on `/blog`, atmo.blog or microcosm's UFOs.
Opening a post in the reader also loads its pictures: uploaded ones from Bluesky's image CDN,
and any picture the post links to from whatever host the author chose, without a referrer.
Those hosts learn the reader's address and that the picture was shown; pictures outside the
CDN have no size limit and no reserved space. Nothing is written.

Not included: recommending, cards for links to a publication, and a publication's colours.

`pnpm test:blog` runs the app in a browser against `pnpm dev` with every request mocked: the
moderation gates of the reader, the profile section, cards and `/blog`, a busy and a failed
index, that a card asks nothing before it is near the screen, a line that is a mini-app, the
comments under a post, a publication's page and subscribing.

## 3D photos

Off until chosen under **Settings → Content and media → 3D photos**: **Off**, **Button** or
**Automatic** (stored on this device; the earlier on/off setting reads as Button). With
**Button**, photos in posts have a small **3D** button in their bottom-right corner (on hover or
focus with a mouse, always on a touch screen; the ALT badge keeps the left corner), and the photo
viewer has one beside the position. Pressing it turns that photo into a fake-3D view in place,
using antfu's [img-auto-parallax](https://github.com/antfu/img-auto-parallax) (MIT; the Depth
Anything V2 Small model is Apache-2.0): the depth is estimated on the device with WebGPU, and the
photo moves with the pointer, or on a phone with its tilt (in posts, with scrolling until tilt
readings arrive). iOS asks before sharing tilt; the 3D button's own tap asks. A photo stays in 3D
in the viewer and back in its post; pressing again shows it flat.

With **Automatic**, photos turn 3D by themselves once they have been at least half in view for
0.4 s (photos scrolled past start nothing): the three nearest the middle of the window, the
viewer's photo first; the others stay flat. The button is then pressed, and turns that photo
off (and back on) for the session, wherever it appears again. The first tap on a photo asks iOS
for tilt. With reduced motion, or Save-Data, Automatic acts as Button: a photo moving that
nobody asked to move, or 25 MB nobody asked for, is what those settings are there to stop.

- **Nothing loads until the first photo turns 3D**: not the library (about 100 KB compressed, in its
  own chunks), not ONNX Runtime's WebAssembly (29 MB, 6 MB compressed, from jsDelivr at the
  installed version and checked against the installed copy's hash, as Cloudflare serves no
  static file over 25 MiB; its script is served with the app), not the depth model
  (19 MB, served with the app, left out of the service worker's cache). GPUs without
  `shader-f16` get the library's other build of the model (27 MB) from Hugging Face instead. Readers who never
  switch it on carry only the setting and the hidden button.
- **At most three photos are in 3D at once**; with Button, turning on a fourth turns off the
  oldest. A photo
  out of view lets go of the GPU after a second and draws again from its kept depth map when it
  returns; a photo in a post follows nothing while the viewer is open over it.
- **Reduced motion**: the pointer only (no scrolling or tilt), with half the depth and slower
  easing.
- **Without WebGPU** (Firefox on macOS, older browsers, a page not on HTTPS) the buttons are not
  shown, or go away after the first press finds no GPU, with a short note. In Automatic they go
  away without a note, and a runtime or model that fails to load stops Automatic until the page
  reloads.
- **Pixels**: the Bluesky CDN sends no CORS headers, so the photo is read through
  `/api/image` on this origin (`src/worker/image.ts`), which passes only post photos
  (`feed_thumbnail` and `feed_fullsize` on `cdn.bsky.app`) and is cached for a week.

The code is in `src/lib/parallax/`. Kit's `PhotoLightbox` takes it through two optional
snippets, `photo` and `actions`.

## Structure

- `src/lib/api.ts` — XRPC clients (AppView, chat, PDS, public) and error handling
- `src/lib/device.ts` — app-owned IndexedDB connections and device cleanup; excludes OAuth storage
- `src/lib/reset.ts` — reset coordination with the optional live editor and a final reload
- `src/lib/state/` — session and preferences, cached lists and queries, optimistic
  overrides for likes, follows and similar
- `src/lib/components/` — app-specific UI built from Kit components
- `src/routes/` — screens; paths match bsky.app, so its links can be opened here
- `src/worker/` — the Worker's routes (`/api/tile-card`, `/api/image`), also answered by `pnpm dev`
