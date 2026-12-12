import { imageResponse } from './image.js';
import { tileCardResponse } from './tile-card.js';
import { cardResponse, previewResponse, statusResponse } from './preview.js';
import type { Env, Renderer } from './cards.js';

type Context = { waitUntil: (promise: Promise<unknown>) => void };

export function createWorker(render?: Renderer) {
	return {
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
			if (render && pathname.startsWith('/api/og/'))
				return cardResponse(request, pathname, env, render);
			const status = /^\/api\/v1\/statuses\/(\d+)$/.exec(pathname);
			if (status && request.method === 'GET') return statusResponse(request, env, status[1]);
			if (pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
			if (!env.ASSETS) return new Response('Not found', { status: 404 });
			return previewResponse(request, pathname, env, render) ?? env.ASSETS.fetch(request);
		}
	};
}

export default createWorker();
