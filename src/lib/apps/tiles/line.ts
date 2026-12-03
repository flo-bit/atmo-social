import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import {
	loadTileCard,
	parseTilePointer,
	type TileCard,
	type TilePointer
} from '@atmo-dev/kit/tiles-data';

/**
 * A line of an article that is nothing but a mini-app's at-URI
 * (`at://<did>/ing.dasl.masl/<rkey>`), shown as its card and played after a click, as on
 * atmo.blog. Only a DID is accepted (`parseTilePointer`); a web address never matches, so
 * link cards in posts are untouched.
 */
export const tileLine: LinkEmbedDefinition<TilePointer> = {
	id: 'tile',
	label: 'mini-app',
	match: () => null,
	matchAtUri: ({ uri }) => parseTilePointer(uri),
	load: () => import('./TileLine.svelte'),
	// Its own Play button is the click; the card is words and a picture from the image CDN.
	requests: 'app'
};

const cards = new Map<string, Promise<TileCard | null>>();
/**
 * A mini-app's card from its own record: name, description and a picture address. This asks
 * the DID directory for the author's server and that server for the record, from the reader's
 * browser, so it is only called for a card near the screen whose author may be shown. Kept for
 * the session; a failure is not, and can be tried again. Null: there is no such mini-app.
 */
export function tileCard(pointer: TilePointer, fetch?: typeof globalThis.fetch) {
	let card = cards.get(pointer.uri);
	if (!card) {
		if (cards.size > 200) cards.clear();
		// The author is looked up by the app, with the reader's moderation; not again here.
		card = loadTileCard(pointer, { handle: false, timeout: 8000, ...(fetch ? { fetch } : {}) });
		cards.set(pointer.uri, card);
		card.catch(() => cards.get(pointer.uri) === card && cards.delete(pointer.uri));
	}
	return card;
}
