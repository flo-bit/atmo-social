import { imageResponse } from './image.js';
import { tileCardResponse } from './tile-card.js';

import { previewResponse, statusResponse } from './preview.js';

type Env = { ASSETS?: { fetch: (request: Request) => Promise<Response> } };
type Context = { waitUntil: (promise: Promise<unknown>) => void };

export default {
	async fetch(request: Request, env: Env, context: Context): Promise<Response> {
		const { pathname } = new URL(request.url);
		if (pathname === '/api/tile-card')
			return tileCardResponse(request, {
				// Cloudflare's cache for this data centre; there is none outside Workers.
				cache: (globalThis.caches as unknown as { default?: Cache } | undefined)?.default,
				waitUntil: (promise) => context.waitUntil(promise)
			});
		if (pathname === '/api/image')
			return imageResponse(request, {
				cache: (globalThis.caches as unknown as { default?: Cache } | undefined)?.default,
				waitUntil: (promise) => context.waitUntil(promise)
			});
		const status = /^\/api\/v1\/statuses\/(\d+)$/.exec(pathname);
		if (status && request.method === 'GET') return statusResponse(status[1]);
		if (pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
		if (!env.ASSETS) return new Response('Not found', { status: 404 });
		return previewResponse(request, pathname, env.ASSETS) ?? env.ASSETS.fetch(request);
	}
};
