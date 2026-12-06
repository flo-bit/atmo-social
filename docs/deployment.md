# Deployment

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

## atmo.social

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
