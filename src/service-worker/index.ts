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
		// The 3D photos' depth model (19 MB), for the few who use it; the HTTP cache keeps it.
		!path.endsWith('.onnx') &&
		!['/oauth-client-metadata.json', '/_headers', '/_redirects'].includes(path)
);
const assetPaths = new Set(assets.map((path) => new URL(path, worker.location.origin).pathname));
// Installed up front: the page itself and the icons. Code, styles and fonts are stored the
// first time they are used, so a screen nobody opens is never downloaded.
const shell = ['/', ...staticAssets.map(({ path }) => `/${path}`)].filter((path) =>
	assetPaths.has(path)
);

/** Store build assets, skipping any already held. Failures are left for the next use. */
async function keep(paths: string[]) {
	const cache = await caches.open(cacheName);
	await Promise.all(
		paths.map(async (path) => {
			if (await cache.match(path, { ignoreVary: true })) return;
			await cache.add(path).catch(() => {});
		})
	);
}

worker.addEventListener('install', (event) => {
	event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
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

// A page that started before this worker controlled it reports what it has already loaded.
worker.addEventListener('message', (event) => {
	const urls: unknown = event.data?.type === 'loaded' ? event.data.urls : null;
	if (!Array.isArray(urls)) return;
	const paths = urls.flatMap((value) => {
		try {
			const url = new URL(String(value), worker.location.origin);
			const own = url.origin === worker.location.origin && !url.search;
			return own && assetPaths.has(url.pathname) ? [url.pathname] : [];
		} catch {
			return [];
		}
	});
	event.waitUntil(keep(paths));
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
				const cache = await caches.open(cacheName);
				const cached = await cache.match(request, { ignoreVary: true });
				if (cached) return cached;
				const response = await fetch(request);
				if (response.ok) event.waitUntil(cache.put(url.pathname, response.clone()));
				return response;
			})()
		);
	}
});
