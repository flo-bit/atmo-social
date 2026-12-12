# Shared link previews

`src/worker/preview.ts` handles recognized crawler GETs to `/profile/:actor`,
`/profile/:actor/post/:rkey` and `/profile/:actor/feed/:rkey`. Other visits go straight
to `ASSETS` with the original request. The crawler list is a performance hint, not an access
check. Unknown preview clients get the generic SPA. Canonicals use the author's DID on
`https://atmo.social`; change `site` before using this Worker on another domain.

The Worker resolves handles first and checks the current handle, DID and record URI against
the anonymous public Bluesky AppView. It requests Bluesky moderation labels with redaction,
never sends browser credentials and does not follow redirects. Each read is limited to 2.5 s
and 256 KiB. Up to 32 distinct lookups can run concurrently per isolate; only overlapping
reads share a result. There is no durable view cache. AppView freshness and label coverage
are upstream constraints; third-party unfurlers can retain copies.

The native `PREVIEW_LIMIT` binding (namespace `4701`) shares 120 requests per minute per
`CF-Connecting-IP` across recognized crawler pages, valid status IDs and generated image
GET/HEAD requests. The Worker checks it once before any AppView lookup, even for warm images.
Counters are approximate and local to each Cloudflare location, not a global budget. The
Worker uses the address only as a limiter key; it does not persist or log it. Missing keys,
missing bindings, errors and denials all skip lookup: crawler HTML gets the generic 200 shell,
status and image clients get non-cacheable 429 with `Retry-After: 60`. Browser navigation,
static files, invalid targets, tile cards and the image proxy don't consume slots.

Kit's `@atmo-dev/kit/og` adapters reject nonempty labels (including logged-out opt-outs and
custom warnings), hidden views and spoilers. The Worker returns the unmodified generic shell
with HTTP 200 on lookup, identity or moderation failure. Both generic and enriched crawler
responses are `no-store`; the service worker only keeps the static `/` as its offline fallback.

- Profiles use a banner then avatar. Feeds use the generator's own art, not posts from the
  feed. `getFeedGenerator` must report an online, valid feed with matching URI and creator;
  the creator and feed must independently pass signed-out moderation.
- Posts use their own photo, gallery image, video still or link thumbnail, not quoted media;
  text-only posts use a compact avatar. Only the Bluesky CDN and video origins are allowed for
  AppView media.
- Eligible posts advertise a same-origin `application/activity+json` alternate. This is a
  Discord compatibility hint, **not** federation: there is no actor or `/users/…` API.
  `GET /api/v1/statuses/:decimalId` returns a Mastodon-shaped JSON subset, including up to
  one visible quote's text. Restricted quotes, including nested labelled media, are omitted.
  Both HTML and status lookups reject a target listed in either supplied threadgate's
  `hiddenReplies`, or a malformed list. The depth-zero AppView response may omit a gate;
  the Worker cannot infer missing restrictions and does not fetch the rest of the thread.
  IDs are reversible and untrusted. Each request repeats the anonymous lookup, checks
  identity and visibility, and returns a matching status or a generic 404. Missing timestamps
  and identities too long to encode still get ordinary HTML metadata.

## Generated images

`wrangler.jsonc` runs `src/worker/with-cards.ts` in production. It advertises 1200×630
JPEGs for profiles and feeds only when `OG_DB` (D1) and `OG_IMAGES` (private R2) are bound
and both caps are positive decimal strings. Otherwise HTML uses existing media. Production
allows 300 render attempts per UTC day (`OG_DAILY`) and 6,000 per UTC calendar month
(`OG_CYCLE`), shared across profiles and feeds. Failed attempts count too. These are **not
billing limits** on CPU, requests, storage or reads. No rendering happens on the HTML path
or in the browser.

The Worker accepts GET/HEAD at `/api/og/profile/:did.jpg` and
`/api/og/feed/:did/:rkey.jpg`. Every request checks the anonymous view before checking
validators, opening the named `atmo-social-og` cache, accessing R2 or rendering. Hidden or
unknown targets return a non-cacheable 404, even with a previously valid ETag. Dynamic
images use `no-store`. The internal content hash covers template, fields and media IDs;
bump `revision` when changing the media selection. Never expose the private cache path.

Kit's `serveOgImage` checks edge cache and R2 before claiming a transactional D1 attempt
and lease. HEAD and known bulk crawlers cannot generate. Only exact Bluesky CDN avatar and
banner paths for the verified DID and immutable blob CID qualify, with or without `@jpeg`.
After admission the loader requests `@jpeg` explicitly. Avatars keep their preset; banners
use `feed_fullsize` for the same blob because the banner preset can exceed the frame limit.
Kit bounds input bytes (2 MiB), time (5 s) and frame dimensions. No arbitrary URL or raw
upload goes to the renderer. Missing art uses the template defaults. Missing bindings,
quota denial or renderer failure return the static `/og.png` with its actual PNG MIME type
and a 60-second TTL. That fallback cannot catch a platform CPU or memory kill.

## Local verification and release

Use the published `@atmo-dev/kit` 0.46.0 or a compatible patch and keep its optional
`@takumi-rs/wasm` peer pinned to `2.18.2`. No local Kit checkout is needed.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm lint
pnpm test --no-file-parallelism --maxWorkers=1
VITE_ORIGIN=https://atmo.social pnpm build
pnpm test src/worker --no-file-parallelism --maxWorkers=1
pnpm exec wrangler deploy --dry-run --outdir .wrangler/prod
node scripts/test-preview-worker.mjs .wrangler/prod
pnpm exec wrangler deploy -c wrangler.lean.jsonc --dry-run --outdir .wrangler/lean
node scripts/test-preview-worker.mjs .wrangler/lean
```

Vitest uses `build/index.html` if present (otherwise `src/app.html`). The workerd script
uses Wrangler's Miniflare, production assets and mocked outbound requests. Both bundles
exercise browser passthrough, existing APIs, post/status visibility changes and the native
limiter (including a separate single-slot test). The production bundle uses local D1 and R2
fixtures only, testing generation, hits, rechecks and quota. Optionally pass a directory containing
`avatar.jpg`, `banner.jpg` and `artwork.jpg`, then an output directory for samples. No live
account, secret or remote binding is required.

`wrangler.cards.jsonc` is **local only**. Keep the TTF data rule and `fetch_redirect_error`
compatibility flag: without that flag, this workerd version rejects Kit's redirect-blocking
JPEG fetch. To initialize a persistent local D1 for Wrangler separately from the tests:

```sh
mkdir -p .wrangler
node --input-type=module -e "import { ogSchema } from '@atmo-dev/kit/og-render'; console.log(ogSchema.join(';\n') + ';')" > .wrangler/og.sql
pnpm exec wrangler d1 execute OG_DB -c wrangler.cards.jsonc --local --file .wrangler/og.sql
```

Dry runs measured ~13.6 KiB gzip for the lean Worker and ~2.24 MiB with fonts and WASM.
One local Apple Silicon workerd run with fixture JPEGs measured ~189 ms wall for the first
profile, ~47 ms for the next cold feed and ~4 ms for hits. Whole-process CPU deltas were
~250/170 ms on the two misses, including runtime compilation, storage and other threads;
these are not Cloudflare billed CPU measurements. Monitor production CPU against the 1,000 ms
limit as well as attempts, fallback rates and storage costs. Bundled fonts have limited
script and emoji coverage.

## Rollback

For an immediate generation pause, set `OG_DAILY` to `"0"` in the production config and
redeploy through the normal release process. Existing image URLs will return static fallback
for visible targets. To remove the renderer entirely, use `src/worker/index.ts` as production
`main` and verify the lean bundle as above. Keep the production name, domain, assets and
limiter; do not deploy either local config. Lean mode uses existing media and returns 404
for generated image routes. Never clear D1 attempt counters when pausing or resuming.

## Other hosted routes (not enabled)

- `/starter-pack/:actor/:rkey` and `/profile/:actor/lists/:rkey` could use public
  `getStarterPack` and `getList` views. Verify URI, creator and labels, then use name,
  description and trusted art only, not membership. Starter packs need Worker routing too.
- `/profile/:actor/blog/:rkey`, `/profile/:actor/publication/:rkey` and
  `/profile/:actor/event/:rkey` would need trusted, moderated public projections of
  `site.standard.document`, `site.standard.publication` and `community.lexicon.calendar.event`
  with publication state, title, summary, safe art and event time. No private events, attendee
  data, raw PDS lookups or arbitrary publication URLs.
- `/profile/:actor/live` would need a public Streamplace channel view with verified creator,
  moderation, fresh online state, title and safe thumbnail. Never include chat or playback URLs.
