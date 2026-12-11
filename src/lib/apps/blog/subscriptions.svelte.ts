import { isDid, isRecordKey } from '@atcute/lexicons/syntax';
import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { createRecord } from '#lib/actions.js';
import { ApiError, errorMessage, get, post } from '#lib/api.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { session } from '#lib/state/session.svelte.js';
import { toast } from '#lib/state/toast.svelte.js';
import { atUri, parseAtUri } from '#lib/util/uri.js';
import { DOCUMENT_COLLECTION, PUBLICATION_COLLECTION } from './records.js';

// Standard.site's com.atproto.lexicon.schema records: both use server-assigned TIDs.
export const SUBSCRIPTION_COLLECTION = 'site.standard.graph.subscription';
export const RECOMMEND_COLLECTION = 'site.standard.graph.recommend';
const graphs = {
	publication: { collection: SUBSCRIPTION_COLLECTION, target: PUBLICATION_COLLECTION },
	document: { collection: RECOMMEND_COLLECTION, target: DOCUMENT_COLLECTION }
};
type Field = keyof typeof graphs;
const PAGES = 10;

export const publicationUri = (did: string, rkey: string) =>
	atUri(did, PUBLICATION_COLLECTION, rkey);

export function validSubject(uri: string, field: Field) {
	const parts = parseAtUri(uri);
	return (
		!!parts &&
		parts.collection === graphs[field].target &&
		isDid(parts.repo) &&
		isRecordKey(parts.rkey)
	);
}

type Listed = { uri: string; cid?: string; value: unknown };
type GraphRecord = { rkey: string; cid?: string };

function subjectOf(value: unknown, field: Field) {
	return (value as Partial<Record<Field, unknown>> | null)?.[field];
}

function recordKey(uri: string, field: Field, did: string) {
	const parts = parseAtUri(uri);
	return parts?.repo === did &&
		parts.collection === graphs[field].collection &&
		isRecordKey(parts.rkey)
		? parts.rkey
		: undefined;
}

/** Undo must remove all records for a subject, including duplicates written by other apps. */
export function bySubject(records: Listed[], did: string, field: Field = 'publication') {
	const found = new Map<string, GraphRecord[]>();
	for (const { uri, cid, value } of records) {
		const subject = subjectOf(value, field);
		if (typeof subject !== 'string' || !validSubject(subject, field)) continue;
		const key = recordKey(uri, field, did);
		if (!key) throw new Error('Could not verify your records');
		found.set(subject, [...(found.get(subject) ?? []), { rkey: key, cid }]);
	}
	return found;
}

/** What the button says and does. */
export function subscribeState(known: {
	signedIn: boolean;
	loaded: boolean;
	failed?: boolean;
	subscribed: boolean;
}): { label: 'Subscribe' | 'Subscribed'; pressed: boolean; disabled: boolean } {
	if (!known.signedIn) return { label: 'Subscribe', pressed: false, disabled: false };
	return known.subscribed
		? { label: 'Subscribed', pressed: true, disabled: false }
		: { label: 'Subscribe', pressed: false, disabled: !known.loaded && !known.failed };
}

class BlogGraph {
	readonly #field: Field;
	#did = $state<string | null>(null);
	// The same account can leave and return while a request is in flight.
	#generation = 0;
	#records = new SvelteMap<string, GraphRecord[]>();
	#busy = new SvelteSet<string>();
	#added = $state.raw<string[]>([]);
	#loading: Promise<void> | undefined;
	#loaded = $state(false);
	#error = $state<string | null>(null);
	#uncertain = false;
	#conflict = false;

	constructor(field: Field) {
		this.#field = field;
	}
	get #mine() {
		return !!session.did && this.#did === session.did;
	}
	get loaded() {
		return this.#mine && this.#loaded;
	}
	get error() {
		return this.#mine ? this.#error : null;
	}
	clear() {
		this.#generation++;
		this.#did = null;
		this.#records.clear();
		this.#busy.clear();
		this.#added = [];
		this.#loading = undefined;
		this.#loaded = false;
		this.#error = null;
		this.#uncertain = false;
		this.#conflict = false;
	}
	#own() {
		const did = session.did ?? null;
		if (did !== this.#did) {
			this.clear();
			this.#did = did;
		}
		return did;
	}

	/** One shared read per collection. A partial list cannot establish absence. */
	load(force = false): Promise<void> {
		const did = this.#own();
		if (this.#loading) return this.#loading;
		if (!did || (!force && (this.#loaded || this.#error)) || this.#busy.size)
			return Promise.resolve();
		const generation = this.#generation;
		this.#error = null;
		this.#loading = (async () => {
			try {
				const records: Listed[] = [];
				let cursor: string | undefined;
				for (let i = 0; i < PAGES; i++) {
					const page = await get('com.atproto.repo.listRecords', {
						repo: did,
						collection: graphs[this.#field].collection,
						limit: 100,
						cursor
					});
					if (!this.#mine || generation !== this.#generation) return;
					records.push(...page.records);
					cursor = page.cursor;
					if (!cursor) break;
				}
				if (cursor) throw new Error('Too many records to verify this action');
				const found = bySubject(records, did, this.#field);
				this.#records.clear();
				for (const [subject, keys] of found) this.#records.set(subject, keys);
				this.#loaded = true;
				this.#uncertain = false;
			} catch (error) {
				if (this.#mine && generation === this.#generation) {
					this.#loaded = false;
					this.#error = errorMessage(error);
				}
			} finally {
				if (generation === this.#generation) this.#loading = undefined;
			}
		})();
		return this.#loading;
	}

	has(subject: string) {
		return this.#mine && this.#records.has(subject);
	}
	busy(subject: string) {
		return this.#mine && this.#busy.has(subject);
	}
	/** New subscriptions first, then the rest as the server lists them. */
	get publications(): string[] {
		if (!this.#mine) return [];
		const added = this.#added.filter((uri) => this.#records.has(uri));
		return [...added, ...[...this.#records.keys()].filter((uri) => !added.includes(uri))];
	}

	async set(subject: string, on: boolean): Promise<void> {
		if (!validSubject(subject, this.#field) || !session.require()) return;
		const did = this.#own();
		if (!did || this.#busy.has(subject)) return;
		const generation = this.#generation;
		const current = () => this.#mine && generation === this.#generation;
		// Never overlap a list refresh with a write. After an ambiguous network failure,
		// confirm the server's state before trying another mutation.
		if (!this.#loaded || this.#uncertain || this.#loading) await this.load(true);
		if (!current() || this.#busy.has(subject)) return;
		if (!this.#loaded || this.#uncertain) return void toast(this.#error ?? 'Please try again');
		if (on === this.#records.has(subject)) return;
		const collection = graphs[this.#field].collection;
		const left = [...(this.#records.get(subject) ?? [])];
		this.#busy.add(subject);
		try {
			if (on) {
				this.#records.set(subject, []);
				if (this.#field === 'publication')
					this.#added = [subject, ...this.#added.filter((uri) => uri !== subject)];
				const made = await createRecord(collection, {
					[this.#field]: subject,
					createdAt: new Date().toISOString()
				});
				if (!current()) return;
				const key = recordKey(made.uri, this.#field, did);
				if (!key) throw new Error('Could not verify the saved record');
				this.#records.set(subject, [{ rkey: key, cid: made.cid }]);
			} else {
				this.#records.delete(subject);
				while (left.length && current()) {
					const { rkey, cid } = left[0];
					const params = { repo: did, collection, rkey };
					let swapRecord = cid;
					if (!swapRecord) {
						// Never delete a key by itself: another client may have repurposed it.
						const fresh = await get('com.atproto.repo.getRecord', params);
						if (!current()) return;
						if (
							recordKey(fresh.uri, this.#field, did) !== rkey ||
							subjectOf(fresh.value, this.#field) !== subject
						)
							throw new ApiError('InvalidSwap', 'This record changed', 409);
						if (!fresh.cid) throw new Error('Could not verify the saved record');
						swapRecord = fresh.cid;
					}
					await post('com.atproto.repo.deleteRecord', { ...params, swapRecord });
					left.shift();
				}
			}
		} catch (error) {
			if (!current()) return;
			this.#uncertain = true;
			if (on) {
				this.#records.delete(subject);
				this.#added = this.#added.filter((uri) => uri !== subject);
			} else {
				this.#records.set(subject, left);
				if (error instanceof ApiError && ['InvalidSwap', 'RecordNotFound'].includes(error.error)) {
					this.#conflict = true;
					return void toast('Your records changed. Check before trying again.');
				}
			}
			toast(errorMessage(error));
		} finally {
			if (current()) {
				this.#busy.delete(subject);
				// Reconcile partial deletes and moved keys once all optimistic writes settle.
				// Leave any surviving duplicates for an explicit retry with their new CIDs.
				if (this.#conflict && !this.#busy.size) {
					this.#conflict = false;
					await this.load(true);
				}
			}
		}
	}
}

export const subscriptions = new BlogGraph('publication');
export const recommendations = new BlogGraph('document');
onAccountChange(() => {
	subscriptions.clear();
	recommendations.clear();
});
