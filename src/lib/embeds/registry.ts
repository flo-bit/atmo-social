import { eventEmbed } from './event/index.js';
import { tangledStringEmbed } from './tangled/index.js';
import type { EmbedHandler, External } from './types.js';

/**
 * Link embeds, tried in order; the first match wins and everything else falls back to the
 * ordinary link card.
 *
 * To add one: create a folder here with an `index.ts` exporting an `EmbedHandler` (a URL
 * matcher and a lazily loaded component taking `EmbedProps`), then list it below.
 */
const handlers: EmbedHandler[] = [eventEmbed, tangledStringEmbed];

export function matchEmbed(external: External): { handler: EmbedHandler; ref: unknown } | null {
	let url: URL;
	try {
		url = new URL(external.uri);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
	for (const handler of handlers) {
		const ref = handler.match(url, external);
		if (ref !== null) return { handler, ref };
	}
	return null;
}
