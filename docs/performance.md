# Speed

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

## Interaction behavior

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
tab closure or sign-out. Without a connection a message waits; see [Chat](./chat.md). The browser warns before leaving
with unconfirmed sends where supported. There are no automatic retries, new credentials,
server bindings or shared caches for this work.

`pnpm test:interactions` uses a local dev server, injected fixture session state, mocked API
responses and no real account/remote writes. It covers delayed thread arrival, retained
Home DOM and scroll, 300-post mobile feeds, profile-tab restoration, queued/failed messages
and immediate replies. Unit tests cover delivery order, retry/acknowledgment handling,
account changes, reply counts and moderation-cache invalidation. These are not live OAuth
or real-PDS write verification.
