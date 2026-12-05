import { imageResponse } from './image.js';
import { tileCardResponse } from './tile-card.js';

/**
 * The Worker in front of the static app (`wrangler.jsonc`). It runs only for `/api/*` (mini-app cards, and post images for the 3D view)
 * (`run_worker_first`); everything else is the build's files, with `index.html` for unknown
 * paths. The dev server answers the same routes (`vite.config.ts`).
 */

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
		if (pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
		return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
	}
};
