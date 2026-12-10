import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import {
	tangledLinkEmbeds,
	type TangledLinkEmbedOptions,
	type TangledLinkEmbedRef
} from '@atmo-dev/kit/tangled';
import { session } from '#lib/state/session.svelte.js';
import { starWriter } from './write.js';

/**
 * Who is signed in, as the cards read it. Kit hands this object to every card it matches, and
 * the cards read it as they draw, so the Star button follows sign-in, sign-out and a switch of
 * account without the embeds being made anew. Signed out there is no button.
 */
export const tangledOptions: TangledLinkEmbedOptions = {
	get write() {
		return session.did ? starWriter : undefined;
	},
	get viewer() {
		return session.did ?? undefined;
	}
};

/**
 * Kit's Tangled embeds (`tangledLinkEmbeds`): repositories, issues, pull requests, commits,
 * lines of a file and snippets. Each is put inside the app's frame (`TangledLink.svelte`),
 * which applies the reader's moderation and reads what the card shows only then. One `load`
 * per kind, so that each of Kit's components is loaded once, with the first such link.
 */
export const tangledEmbeds: LinkEmbedDefinition<TangledLinkEmbedRef>[] = tangledLinkEmbeds(
	tangledOptions
).map(({ id, label, match, load: card }) => {
	let loading: ReturnType<LinkEmbedDefinition['load']> | undefined;
	const load = () =>
		(loading ??= Promise.all([import('./TangledLink.svelte'), card()]).then(
			([frame, kit]) => {
				frame.cards[id] = { Card: kit.default, label };
				return frame;
			},
			// A chunk that did not arrive is asked for again by the next card.
			(error) => {
				loading = undefined;
				throw error;
			}
		));
	// Without Kit's `data`: nothing is read ahead of the frame's moderation.
	return { id, label, match, load };
});

const READS = new Set(['tangled-commit', 'tangled-file', 'tangled-snippet']);
/**
 * In a chat, where anyone can post a link, the cards that read the most and show the linked
 * text wait for a click (`clickToLoad`), as Kit suggests.
 */
export const loadInChatOnClick = (embed: { id: string }) => READS.has(embed.id);
