# Deployment

The build is a static single-page app. Serve `build/` from the site root with `index.html`
as the fallback for unknown paths. The Worker in `src/worker/` serves `/api/tile-card`,
`/api/image` and [shared link previews](./previews.md). Without it the app works, mini-apps
named in articles, chat and descriptions stay links, 3D photos fail with a note, and links
get the generic site card. `pnpm dev` forwards `/api/*` to the lean Worker without
Cloudflare bindings; use the local workerd tests for previews, rate limiting and generated cards.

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
`atmo.social` custom domain. The Worker (`src/worker/with-cards.ts`) runs first for
`/api/*` and `/profile/*`; other paths use static assets directly. Production uses Workers
Paid with a 1,000 ms CPU limit per invocation, the `PREVIEW_LIMIT` rate limiter, D1
`atmo-social-og` for render budgets and leases, and private Standard R2 bucket
`atmo-social-og-images` with 30-day expiration. Keep the bucket private and the migrated
D1 counters intact across deploys. The named generated-image cache is separate from the
tile and image proxy cache. Do not add blanket CDN caching to preview routes.

See [previews](./previews.md) for local production-bundle verification, caps, fallback
and rollback. `wrangler.lean.jsonc` and `wrangler.cards.jsonc` are local configurations,
not deploy targets. Workers Builds deploys every push to `master` with:

| Setting       | Value                                        |
| ------------- | -------------------------------------------- |
| Build command | `VITE_ORIGIN=https://atmo.social pnpm build` |
| Deploy        | `pnpm exec wrangler deploy`                  |

To deploy by hand:

```sh
VITE_ORIGIN=https://atmo.social pnpm build && pnpm exec wrangler deploy
```
