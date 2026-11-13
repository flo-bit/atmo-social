# Atmo Social

A social client for the Atmosphere, written in Svelte 5 with
[Atmo Kit](https://github.com/flo-bit/atmo-kit). It talks to the Bluesky AppView and chat
service directly from the browser; there is no server component.

## What it covers

- Home with pinned feed tabs, new-post indicator, and Following-feed preferences
- Posts with images, video, link cards, quotes and record cards; likes, reposts, quotes,
  replies, saves, sharing, thread muting, hiding, pinning, deleting and reporting
- Threads with ancestors, sorted reply chains and reply sorting
- Composer with threads, mentions, links, tags, up to ten images (gallery beyond four) with
  descriptions, video with captions, GIFs, emoji, link previews, quotes, post languages,
  reply and quote rules with saved defaults, content warnings, drafts, and drag, drop and paste
- Profiles with tabs, follow/mute/block, list membership, editing and messaging
- Search (posts, people, feeds), trending topics, hashtags
- Notifications with grouping and a mentions filter
- Feeds (saved, pinned, reordering, discovery) in the Feeds tab of your profile, feed pages, and interaction reports to feeds that accept them
- Lists and moderation lists (create, edit, members, pin, mute/block), starter packs
- Direct messages with reactions, requests and unread counts
- Saved posts, appearance, languages, content filters, muted words, muted/blocked accounts
- Moderation labels, mutes, blocks and muted words applied everywhere content is shown

Signed-out visitors can browse public content; anything that needs an account opens sign-in.

Not included: multiple accounts, image cropping, push notifications, notification settings, group-chat management, labeler subscriptions,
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
pnpm build        # static build in build/
pnpm test:smoke   # signed-out browser test against a running app (default :5173),
                  # using the live public network: `pnpm test:smoke http://127.0.0.1:5173`
```

## Deployment

The build is a static single-page app. Serve `build/` from the site root with `index.html`
as the fallback for unknown paths.

Set the public origin at build time; it becomes the OAuth client ID and redirect URI in
the prerendered `/oauth-client-metadata.json`:

```sh
VITE_ORIGIN=https://social.example.com pnpm build
```

| Variable            | Purpose                                                  |
| ------------------- | -------------------------------------------------------- |
| `VITE_ORIGIN`       | Public origin, no trailing slash. Required for sign-in.  |
| `VITE_REPORT_EMAIL` | Optional mailbox offered as a fallback in report dialogs |

Sessions, including tokens, are kept in the browser's storage, so the origin must be
protected against script injection. The app requests the `atproto`, `transition:generic`
and `transition:chat.bsky` scopes.

### atmo.social

Production is the assets-only Cloudflare Worker `atmo-social` (see `wrangler.jsonc`) on the
`atmo.social` custom domain. Workers Builds deploys every push to `master` with:

| Setting       | Value                                        |
| ------------- | -------------------------------------------- |
| Build command | `VITE_ORIGIN=https://atmo.social pnpm build` |
| Deploy        | `pnpm exec wrangler deploy`                  |

To deploy by hand:

```sh
VITE_ORIGIN=https://atmo.social pnpm build && pnpm exec wrangler deploy
```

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

## Link embeds

Links to known kinds of records are shown as richer embeds instead of a link card. They
are matched on the URL alone, so they work for posts made from any client, and each one
is loaded only when it first appears.

- **Events**: atmo.rsvp event links show date, place and attendees, with RSVP buttons.
- **Tangled strings**: shared code snippets, syntax-highlighted.

To add one, create a folder in `src/lib/embeds/` whose `index.ts` exports an
`EmbedHandler` (a URL matcher plus a lazily imported component that receives
`EmbedProps`), and list it in `src/lib/embeds/registry.ts`. If the content cannot be
loaded, the component calls `onfail()` and the ordinary link card is shown.

Post text also renders `inline code` and fenced code blocks, highlighted with
highlight.js grammars (`src/lib/code/`, `CodeBlock.svelte`).

## Structure

- `src/lib/api.ts` — XRPC clients (AppView, chat, PDS, public) and error handling
- `src/lib/state/` — session and preferences, cached lists and queries, optimistic
  overrides for likes, follows and similar
- `src/lib/components/` — app-specific UI built from Kit components
- `src/routes/` — screens; paths match bsky.app, so its links can be opened here
