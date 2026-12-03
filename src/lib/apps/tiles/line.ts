import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import {
	tileCardFrom,
	tileLinkEmbed,
	type TileLinkEmbedOptions,
	type TileLinkEmbedRef,
	type TileVerdictContext
} from '@atmo-dev/kit/tiles';
import type { AppBskyActorDefs } from '@atcute/bluesky';
import type { TileCard, TilePointer } from '@atmo-dev/kit/tiles-data';
import { session } from '#lib/state/session.svelte.js';
import { profileHref } from '#lib/util/uri.js';
import { accountOf, cardVerdict, standing, type Standing } from './accounts.svelte.js';

/**
 * A mini-app named by its at-URI (`at://<did>/ing.dasl.masl/<rkey>`) where Kit draws text: a
 * line of an article, a chat message, a video's description. Kit's `tileLinkEmbed`: its card,
 * which plays after a click. Only a DID is accepted (`parseTilePointer`); a web address never
 * matches, so link cards in posts are untouched.
 *
 * The card comes from this app's own endpoint (`src/worker/tile-card.ts`), never from the
 * author's servers, which would learn the address of everyone who saw the link. Nothing of the
 * mini-app is asked for before the moderation of its author and of whoever wrote the link is
 * known (`accounts.svelte.ts`).
 */

export const TILE_CARD_ENDPOINT = '/api/tile-card';

const fromApp = tileCardFrom(TILE_CARD_ENDPOINT);
const cards = new Map<string, Promise<TileCard | null>>();

/**
 * A card from the endpoint, kept for the session (a failure is not, and is asked again). The
 * author is named with the handle the reader's own lookup of them has, the one their moderation
 * was decided on.
 */
export async function loadTileCard(pointer: TilePointer): Promise<TileCard | null> {
	let card = cards.get(pointer.uri);
	if (!card) {
		if (cards.size > 500) cards.clear();
		// Without the asking card's signal: another card may be waiting for the same answer.
		card = fromApp(pointer);
		cards.set(pointer.uri, card);
		card.catch(() => cards.get(pointer.uri) === card && cards.delete(pointer.uri));
	}
	const found = await card;
	const handle = accountOf(pointer.did)?.handle;
	return found && { ...found, author: { did: pointer.did, ...(handle ? { handle } : {}) } };
}

/** How the writer of a link stands, by their DID, for the card's verdict. */
export type Writers = (did: string) => Standing | undefined;
const looked: Writers = (did) => standing(accountOf(did));

/**
 * The card's verdict: the writer's moderation (`writers`, by `by`) and the author's. Text
 * without a writer (an article, which is shown only once its author's moderation allowed it)
 * and the reader's own go by the author alone.
 */
export const tileCardVerdict =
	(writers: Writers = looked) =>
	(pointer: TilePointer, _card: unknown, { by }: TileVerdictContext) =>
		cardVerdict(by === undefined || by === session.did ? {} : writers(by), looked(pointer.did));

// One function for every such embed, so that the component is loaded once (Kit keeps loaded
// components by `load`). Kit's own card is put inside the app's frame (`TileLink.svelte`).
let loading: ReturnType<LinkEmbedDefinition['load']> | undefined;
const load = () =>
	(loading ??= Promise.all([import('./TileLink.svelte'), tileLinkEmbed().load()]).then(
		([own, kit]) => {
			own.kit.Card = kit.default;
			return own;
		},
		// A chunk that did not arrive is asked for again by the next card.
		(error) => {
			loading = undefined;
			throw error;
		}
	));

/** A mini-app embed with this app's card source, author links and moderation. */
export function tileEmbed(
	options: Pick<TileLinkEmbedOptions, 'compact' | 'verdict'> = {}
): LinkEmbedDefinition<TileLinkEmbedRef, TileCard> {
	return {
		...tileLinkEmbed({
			loadCard: loadTileCard,
			verdict: tileCardVerdict(),
			authorHref: (did, handle) => profileHref({ did, handle }),
			...options
		}),
		load
	};
}

/** In articles, full size, as in a post. A chat makes it small itself. */
export const tileLine = tileEmbed();
/** In a description or a comment: the small card, which opens the mini-app over the page. */
export const tileCardEmbed = tileEmbed({ compact: true });
/**
 * In a stream's chat: the small card, with the sender as the chat's own moderation checked them
 * (`moderateChat`): not checked yet, nothing of the mini-app.
 */
export const chatTileEmbed = (
	senders: ReadonlyMap<string, AppBskyActorDefs.ProfileViewDetailed | null>
) => tileEmbed({ compact: true, verdict: tileCardVerdict((did) => standing(senders.get(did))) });
