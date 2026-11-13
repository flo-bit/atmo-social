import { immutable, assets as staticAssets } from '$app/manifest';
import { version } from '$app/env';
import { self as worker } from '$app/service-worker';
const prefix = 'atmo-social-shell-';
const cacheName = `${prefix}${version}`;
// Only public, build-owned assets. Never store API responses, OAuth metadata,
// navigation URLs (which can contain OAuth codes), or user media here.
const assets = [
	...new Set([...immutable, ...staticAssets].map(({ path }) => `/${path}`).concat('/'))
].filter(
	(path) =>
		!path.endsWith('.map') &&
		!['/oauth-client-metadata.json', '/_headers', '/_redirects'].includes(path)
);
const assetPaths = new Set(assets.map((path) => new URL(path, worker.location.origin).pathname));

worker.addEventListener('install', (event) => {
	event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(assets)));
	// Do not skipWaiting: existing tabs must keep their matching JS chunks until closed.
});

worker.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const name of await caches.keys()) {
				if (name.startsWith(prefix) && name !== cacheName) await caches.delete(name);
			}
			await worker.clients.claim();
		})()
	);
});

worker.addEventListener('fetch', (event) => {
	const { request } = event;
	const url = new URL(request.url);
	if (request.method !== 'GET' || url.origin !== worker.location.origin) return;

	if (request.mode === 'navigate') {
		event.respondWith(
			(async () => {
				try {
					return await fetch(request);
				} catch {
					const shell = await (await caches.open(cacheName)).match('/');
					return shell ?? Response.error();
				}
			})()
		);
	} else if (assetPaths.has(url.pathname) && !url.search) {
		event.respondWith(
			(async () => {
				// These are public build assets. Dev/preview servers may vary on Origin;
				// module requests include it while the install-time fetch does not.
				const cached = await (await caches.open(cacheName)).match(request, { ignoreVary: true });
				return cached ?? fetch(request);
			})()
		);
	}
});
