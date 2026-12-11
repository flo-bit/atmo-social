import { isCanonicalResourceUri, parseCanonicalResourceUri } from '@atcute/lexicons/syntax';
import * as TID from '@atcute/tid';
import type { ReviewCardModel, ReviewLikes } from '@atmo-dev/kit/watch';
import { SvelteMap } from 'svelte/reactivity';
import { get, post, requestAccount, waitForAuth } from '#lib/api.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { toast } from '#lib/state/toast.svelte.js';
import { REVIEW_COLLECTION } from './api.js';

const COLLECTION = 'social.popfeed.feed.like';
type Like = { uri: string; cid: string };
const failed = () => new Error('Could not update your like. Please try again.');

function recordKey(uri: string, did: string, collection: string) {
	if (!isCanonicalResourceUri(uri)) return;
	const record = parseCanonicalResourceUri(uri);
	if (record.repo === did && record.collection === collection) return record.rkey;
}

/** Read only our own likes. Never send a viewer DID and their reading history to the index. */
class ViewerLikes implements ReviewLikes {
	#likes = new SvelteMap<string, Like>();
	#counts = new SvelteMap<string, number>();
	#duplicates = new Set<string>();
	#pending = new Map<string, Promise<string | null>>();
	#keys = new Map<string, string>();
	#ready = $state(false);
	#loading?: Promise<void>;
	#retryAt = 0;

	constructor(readonly did: string) {}

	#check() {
		if (current !== this || requestAccount() !== this.did) throw failed();
	}

	load() {
		if (Date.now() < this.#retryAt) return;
		return (this.#loading ??= this.#read().catch(() => {
			if (current !== this) return;
			toast('Could not load review likes.');
			// A later visit can try again, without a retry storm as more cards scroll in.
			this.#likes.clear();
			this.#duplicates.clear();
			this.#loading = undefined;
			this.#retryAt = Date.now() + 60_000;
		}));
	}

	async #read() {
		await waitForAuth();
		let cursor: string | undefined;
		for (let page = 0; page < 10; page++) {
			this.#check();
			const result = await get(
				'com.atproto.repo.listRecords',
				{
					repo: this.did,
					collection: COLLECTION,
					limit: 100,
					cursor
				},
				{ signal: AbortSignal.timeout(10_000) }
			);
			this.#check();
			for (const { uri, cid, value } of result.records) {
				const { subjectUri, subjectType } = value;
				if (typeof subjectUri !== 'string' || value.$type !== COLLECTION) continue;
				if (
					!recordKey(uri, this.did, COLLECTION) ||
					typeof cid !== 'string' ||
					!cid ||
					(subjectType !== undefined && subjectType !== 'review')
				) {
					// An ambiguous match must not authorize either another like or a delete.
					this.#duplicates.add(subjectUri);
					continue;
				}
				const previous = this.#likes.get(subjectUri);
				if (previous && previous.uri !== uri) this.#duplicates.add(subjectUri);
				else this.#likes.set(subjectUri, { uri, cid });
			}
			cursor = result.cursor;
			if (!cursor) {
				this.#ready = true;
				return;
			}
		}
		// With a partial list, absence isn't evidence that a new like is safe.
		throw failed();
	}

	available(review: ReviewCardModel) {
		return (
			this.#ready &&
			!this.#duplicates.has(review.uri) &&
			!!recordKey(review.uri, review.author.did, REVIEW_COLLECTION)
		);
	}

	view(review: ReviewCardModel): ReviewCardModel {
		return {
			...review,
			viewerLikeUri: this.#ready ? (this.#likes.get(review.uri)?.uri ?? null) : null,
			likeCount: this.#counts.get(review.uri) ?? review.likeCount
		};
	}

	// Kit handles optimism, rollback and status announcements on each pressed card. Copies of
	// that card share the write and its result, never a speculative URI they could delete.
	#change(review: ReviewCardModel, remove?: string) {
		this.#check();
		const subject = review.uri;
		if (!this.available(review)) throw failed();
		const pending = this.#pending.get(subject);
		if (pending) return pending;
		const write = this.#write(review, remove)
			.catch(() => {
				throw failed();
			})
			.finally(() => this.#pending.delete(subject));
		this.#pending.set(subject, write);
		return write;
	}

	async #write(review: ReviewCardModel, remove?: string) {
		const subjectUri = review.uri;
		const previous = this.#likes.get(subjectUri);
		const target = { repo: this.did, collection: COLLECTION };
		if (remove !== undefined) {
			const rkey = recordKey(remove, this.did, COLLECTION);
			if (!rkey || previous?.uri !== remove) throw failed();
			// The CID binds the delete to the exact record whose subject we checked on the PDS.
			await post('com.atproto.repo.deleteRecord', { ...target, rkey, swapRecord: previous.cid });
			this.#check();
			this.#likes.delete(subjectUri);
			this.#counts.set(subjectUri, Math.max(0, review.likeCount - 1));
			return null;
		}
		if (previous) return previous.uri;
		// Reuse the TID on retry in case the response, rather than the write, was lost.
		const rkey = this.#keys.get(subjectUri) ?? TID.now();
		this.#keys.set(subjectUri, rkey);
		const { uri, cid } = await post('com.atproto.repo.createRecord', {
			...target,
			rkey,
			record: {
				$type: COLLECTION,
				subjectUri,
				subjectType: 'review',
				createdAt: new Date().toISOString()
			}
		});
		this.#check();
		if (recordKey(uri, this.did, COLLECTION) !== rkey || !cid) throw failed();
		this.#keys.delete(subjectUri);
		this.#likes.set(subjectUri, { uri, cid });
		this.#counts.set(subjectUri, review.likeCount + 1);
		return uri;
	}

	async like(review: ReviewCardModel) {
		const created = !this.#likes.has(review.uri);
		const uri = await this.#change(review);
		if (!uri) throw failed();
		return { uri, created };
	}

	async unlike(review: ReviewCardModel, uri: string) {
		if (await this.#change(review, uri)) throw failed();
	}
}

let current: ViewerLikes | undefined;
onAccountChange(() => (current = undefined));

export function likesFor(did: string) {
	if (current?.did !== did) current = new ViewerLikes(did);
	return current;
}
