// Optional Wrangler entry only. The default Worker and client never load the renderer.
import wasm from '@takumi-rs/wasm/auto';
import regular from '@atmo-dev/kit/og-render/fonts/NotoSans-Regular.ttf';
import bold from '@atmo-dev/kit/og-render/fonts/NotoSans-Bold.ttf';
import { fetchOgJpeg, serveOgImage } from '@atmo-dev/kit/og-render';
import { budget, site } from './cards.js';
import { createWorker } from './index.js';

const cdn = 'https://cdn.bsky.app';

export default createWorker(async (request, env, card) => {
	const limits = budget(env);
	const cache = limits ? await caches.open('atmo-social-og').catch(() => undefined) : undefined;
	return serveOgImage({
		request,
		app: 'atmo-social',
		card,
		revision: 'bsky-derivatives-v2',
		assets: {
			wasm,
			regular,
			bold,
			loadImage(ref) {
				if (
					!/^(avatar|feed_fullsize)\/plain\/did:(plc|web):[a-zA-Z0-9.-]+\/bafkrei[a-z2-7]{52}@jpeg$/.test(
						ref
					)
				)
					throw new Error('Invalid derivative');
				return fetchOgJpeg(new URL(`/img/${ref}`, cdn), cdn);
			}
		},
		bucket: limits ? env.OG_IMAGES : undefined,
		budget: limits,
		edge: cache ? { cache, origin: site.origin } : undefined,
		fallback: () => env.ASSETS!.fetch(new Request(`${site.origin}/og.png`))
	});
});
