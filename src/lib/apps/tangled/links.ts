import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import {
	tangledLinkEmbeds,
	type TangledLinkEmbedOptions,
	type TangledLinkEmbedRef
} from '@atmo-dev/kit/tangled';
import { session } from '#lib/state/session.svelte.js';
import { writerFor } from './write.js';

/**
 * Who is signed in, as the cards read it. Kit hands this object to every card it matches, and
 * the cards read it as they draw, so the Star button follows sign-in, sign-out and a switch of
 * account without the embeds being made anew. Signed out there is no button.
 */
export const tangledOptions: TangledLinkEmbedOptions = {
	get write() {
		return session.did ? writerFor(session.did) : undefined;
	},
	get viewer() {
		return session.did ?? undefined;
	}
};

/**
 * Kit's Tangled embeds (`tangledLinkEmbeds`): repositories, issues, pull requests, commits,
 * lines of a file and snippets. Each is put inside the app's frame (`TangledLink.svelte`),
 * which applies the reader's moderation and reads what the card shows only then: without Kit's
 * `data`, nothing is read ahead of it. One `load` per kind, so that Kit keeps each card once.
 */
export const tangledEmbeds: LinkEmbedDefinition<TangledLinkEmbedRef>[] = tangledLinkEmbeds(
	tangledOptions
).map((embed) => ({
	...embed,
	data: undefined,
	load: () =>
		Promise.all([import('./TangledLink.svelte'), embed.load()]).then(([frame, kit]) => {
			frame.cards[embed.id] = { Card: kit.default, label: embed.label };
			return frame;
		})
}));

const READS = new Set(['tangled-commit', 'tangled-file', 'tangled-snippet']);
/**
 * In a chat, where anyone can post a link, the cards that read the most and show the linked
 * text wait for a click (`clickToLoad`), as Kit suggests.
 */
export const loadInChatOnClick = (embed: { id: string }) => READS.has(embed.id);
