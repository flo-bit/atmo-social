# Shared link previews

`src/worker/preview.ts` handles recognized crawler GETs to `/profile/:actor` and
`/profile/:actor/post/:rkey`. Other visits go straight to `ASSETS` with the original
request. The crawler list is a performance hint, not an access check. Unknown preview
clients get the generic SPA. Canonicals always use the author's DID on `https://atmo.social`;
change the site configuration before using this Worker on another domain.

The Worker resolves handles first and checks the current handle, DID and post URI against
the anonymous public Bluesky AppView. It requests Bluesky moderation labels with redaction,
never sends browser credentials and does not follow redirects. Each read is limited to 2.5 s
and 256 KiB. Up to 32 distinct lookups can run concurrently per isolate; only overlapping
reads share a result. There is no durable cache or per-client rate limiter. Configure edge
rate limits for both route families if needed. AppView freshness and label coverage are
upstream constraints; third-party unfurlers can also keep their own copies.

Kit's `@atmo-dev/kit/og` adapters reject nonempty labels (including logged-out opt-outs and
custom warnings), hidden views and spoilers. The Worker returns the unmodified generic shell
with HTTP 200 on lookup, identity or moderation failure. Both generic and enriched crawler
responses are `no-store`; the service worker only keeps the static `/` as its offline fallback.
Profiles use a banner then avatar. Posts use their own photo, video still or link thumbnail,
not quoted media; text-only posts use a compact avatar. Only the Bluesky CDN and video
origins are allowed for AppView media.

Eligible posts also advertise a same-origin `application/activity+json` alternate. This is a
Discord compatibility hint, **not** federation: there is no actor or `/users/…` API. A client
can ask `GET /api/v1/statuses/:decimalId` for a small Mastodon-shaped JSON projection. IDs
are reversible and untrusted. Each request repeats the anonymous lookup, checks identity and
visibility, and returns a matching status or a generic 404. Missing timestamps and identities
too long to encode still get ordinary HTML metadata. Quote text is disabled via `site.visible`
until the linked Kit checks labels on nested record-with-media attachments in quotes. Keep
the nested-label regression test when removing that veto.

## Local verification and release

Until the registry release with `@atmo-dev/kit/og`, link a built Kit checkout containing
that export (tested at `c1ea31e`). Do not deploy from the current registry pin. Update the
pin and lockfile to a published version and repeat verification before merging.

```sh
pnpm install --frozen-lockfile
ATMO_KIT_PATH=/path/to/kit pnpm kit:local
VITE_ORIGIN=https://atmo.social pnpm build
pnpm test src/worker --no-file-parallelism --maxWorkers=1
pnpm exec wrangler deploy --dry-run
```

The Worker tests mock all network reads and use `build/index.html` if present (otherwise
`src/app.html`). For workerd, run the dry-run bundle with local `ASSETS` and a fixture
outbound service; check a browser navigation, crawler HTML, status lookup, then a newly
labelled version of the same post. No account, secret or remote binding is required.

## Later integration

- Pass `previewResponse` a fourth argument mapping a verified profile DID to a `PreviewImage`
  on this origin when a renderer is available. The image route must independently recheck
  visibility before serving or generating anything. Prefer `/api/og/profile/:did.jpg` under
  the existing Worker-first rule; allow GET/HEAD only. Reject hidden profiles before reading
  validators or caches. Use Kit's budgeted `serveOgImage` with local-only storage first,
  immutable sanitized derivatives, and the existing `/og.png` asset on quota or render
  failure. Leave the hook off until CPU, rate limits, private R2 and D1 are approved.
  No renderer is bundled now.
- `/starter-pack/:actor/:rkey`, `/profile/:actor/feed/:rkey` and `/profile/:actor/lists/:rkey`
  could use public `getStarterPack`, `getFeedGenerator` and `getList` views. Verify the record
  URI, creator and labels, then use name, description and trusted art only, not membership.
  Start with feeds: a single AppView generator view and an existing Worker-first route
  suffice. Starter packs would need their own Worker routing rule.
- `/profile/:actor/blog/:rkey`, `/profile/:actor/publication/:rkey` and
  `/profile/:actor/event/:rkey` would need trusted, moderated public projections of
  `site.standard.document`, `site.standard.publication` and `community.lexicon.calendar.event`
  with publication state, title, summary, safe art and event time. No private events, attendee
  data, raw PDS lookups or arbitrary publication URLs.
- `/profile/:actor/live` would need a public Streamplace channel view with verified creator,
  moderation, fresh online state, title and safe thumbnail. Never include chat or playback URLs.

None of these additional routes currently trigger preview lookups.
