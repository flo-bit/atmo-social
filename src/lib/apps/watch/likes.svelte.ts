import type { ReviewCardModel, ReviewLikes } from '@atmo-dev/kit/watch';
import { ViewerReviewLikes } from '@atmo-dev/kit/watch-data';
import { untrack } from 'svelte';
import { waitForAuth } from '#lib/api.js';
import { viewerRecords } from '#lib/apps/viewer-records.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { toast } from '#lib/state/toast.svelte.js';

const failed = () => new Error('Could not update your like. Please try again.');

class ViewerLikes implements ReviewLikes {
	#likes: ViewerReviewLikes;
	#revision = $state(0);
	#loading?: Promise<void>;
	#retryAt = 0;

	constructor(readonly did: string) {
		this.#likes = new ViewerReviewLikes({
			...viewerRecords(did, () => current === this, 10_000),
			changed: () => untrack(() => this.#revision++)
		});
	}

	load() {
		if (Date.now() < this.#retryAt) return;
		return (this.#loading ??= waitForAuth()
			.then(() => this.#likes.load())
			.catch(() => {
				if (current !== this) return;
				toast('Could not load review likes.');
				// Avoid a retry storm as more cards scroll in.
				this.#loading = undefined;
				this.#retryAt = Date.now() + 60_000;
			}));
	}
	available(review: ReviewCardModel) {
		void this.#revision;
		return this.#likes.available(review);
	}
	view(review: ReviewCardModel) {
		void this.#revision;
		return this.#likes.view(review);
	}
	async like(review: ReviewCardModel) {
		try {
			return await this.#likes.like(review);
		} catch {
			throw failed();
		}
	}
	async unlike(review: ReviewCardModel, uri: string) {
		try {
			await this.#likes.unlike(review, uri);
		} catch {
			throw failed();
		}
	}
}

let current: ViewerLikes | undefined;
onAccountChange(() => (current = undefined));

export function likesFor(did: string) {
	if (current?.did !== did) current = new ViewerLikes(did);
	return current;
}
