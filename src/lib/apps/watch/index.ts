import type { LinkEmbedDefinition } from '@atmo-dev/kit';
import { watchReviewLinkEmbed, type ReviewLinkEmbedRef } from '@atmo-dev/kit/watch';
import { Clapperboard } from '@sketchyicons/svelte';
import type { AtmoApp } from '../types.js';
import { LIST_ITEM_COLLECTION, REVIEW_COLLECTION } from './api.js';

// Kit's review card for links to a review on atmo.watch or Popfeed, and for a line that is a
// review's at-URI. It leads to the review on atmo.watch. The review and its author are read
// here (`embed.ts`), with the reader's moderation; links to a title stay link cards.
export const kitEmbed = watchReviewLinkEmbed({
	load: async (ref) => (await import('./embed.js')).loadReview(ref)
});

export const reviewEmbed: LinkEmbedDefinition<ReviewLinkEmbedRef> = {
	...kitEmbed,
	load: () => import('./ReviewEmbed.svelte')
};

export const watch: AtmoApp = {
	id: 'watch',
	label: 'Movies & TV',
	icon: Clapperboard,
	description: 'Films and shows people watch and review, from atmo.watch.',
	linkEmbeds: [reviewEmbed],
	page: '/watch',
	profile: {
		collections: [REVIEW_COLLECTION, LIST_ITEM_COLLECTION],
		sections: [
			{ id: 'watched', label: 'Watched' },
			{ id: 'reviews', label: 'Reviews' },
			{ id: 'watchlist', label: 'Watchlist' }
		],
		load: () => import('./WatchProfile.svelte')
	}
};
