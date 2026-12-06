# Installable app (PWA)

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
