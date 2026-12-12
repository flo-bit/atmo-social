# Development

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
pnpm test:watch    # Movies & TV: profiles, /watch and review cards against pnpm dev; mocked network
pnpm test:tangled  # Tangled cards, stars, moderation and the profile section, same way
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

## Structure

- `src/lib/api.ts` — XRPC clients (AppView, chat, PDS, public) and error handling
- `src/lib/apps/viewer-records.ts` — sign-in-bound PDS transport for Kit’s article graphs,
  Grain actions, review likes and Tangled stars. The app drops adapters on account change and
  checks the active login again after the auth wait, immediately before dispatch. Direct
  same-DID reauthorization also resets adapters and remounts account-bound screens. The
  pinned OAuth browser SDK rotates its `svelte-atproto:session:<client_id>:<did>` marker on
  login, not token refresh. Recheck that convention on SDK upgrades. For legacy sessions
  without a marker, a replacement agent conservatively resets the adapters.
- `src/lib/device.ts` — app-owned IndexedDB connections and device cleanup; excludes OAuth storage
- `src/lib/reset.ts` — reset coordination with the optional live editor and a final reload
- `src/lib/state/` — session and preferences, cached lists and queries, optimistic
  overrides for likes, follows and similar
- `src/lib/components/` — app-specific UI built from Kit components
- `src/routes/` — screens; paths match bsky.app, so its links can be opened here
- `src/worker/` — the Worker's routes (`/api/tile-card`, `/api/image`), also answered by `pnpm dev`
