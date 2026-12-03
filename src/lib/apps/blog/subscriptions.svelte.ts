import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { createRecord, deleteRecord } from '#lib/actions.js';
import { errorMessage, get } from '#lib/api.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { session } from '#lib/state/session.svelte.js';
import { toast } from '#lib/state/toast.svelte.js';
import { parseAtUri } from '#lib/util/uri.js';
import { PUBLICATION_COLLECTION } from './records.js';

// The reader's subscriptions to publications: `site.standard.graph.subscription` records in
// their own account, each naming a publication. Written as atmo.blog writes them
// (`{ $type, publication, createdAt }`, a key the server chooses), so the two stay in step.

export const SUBSCRIPTION_COLLECTION = 'site.standard.graph.subscription';
/** Records read at most: ten requests. */
const MOST = 1000;

export const publicationUri = (did: string, rkey: string) =>
	`at://${did}/${PUBLICATION_COLLECTION}/${rkey}`;

type Listed = { uri: string; value: unknown };

/**
 * Subscription records by the publication they name, as record keys, in the order given.
 * Records that name no publication are left out. Several for one publication (written by two
 * apps, or twice) all count: unsubscribing removes every one.
 */
export function bySubject(records: Listed[]): Map<string, string[]> {
	const found = new Map<string, string[]>();
	for (const { uri, value } of records) {
		const subject = (value as { publication?: unknown } | null)?.publication;
		const rkey = parseAtUri(uri)?.rkey;
		if (typeof subject !== 'string' || !rkey) continue;
		if (parseAtUri(subject)?.collection !== PUBLICATION_COLLECTION) continue;
		found.set(subject, [...(found.get(subject) ?? []), rkey]);
	}
	return found;
}

/** What the button says and does. */
export function subscribeState(known: {
	signedIn: boolean;
	loaded: boolean;
	/** The reader's records could not be read; a click tries again. */
	failed?: boolean;
	subscribed: boolean;
}): { label: 'Subscribe' | 'Subscribed'; pressed: boolean; disabled: boolean } {
	// Signed out it is the way in; signed in it waits while the reader's own records are read.
	if (!known.signedIn) return { label: 'Subscribe', pressed: false, disabled: false };
	return known.subscribed
		? { label: 'Subscribed', pressed: true, disabled: false }
		: { label: 'Subscribe', pressed: false, disabled: !known.loaded && !known.failed };
}

const PENDING = 'pending';

class Subscriptions {
	/** Whose these are; another account's are never shown. */
	#did = $state<string | null>(null);
	#records = new SvelteMap<string, string[]>();
	/** Publications with a change under way, so that a second click does nothing. */
	#busy = new SvelteSet<string>();
	/** Those whose record is being written or removed just now: a list read meanwhile is older. */
	#writing = new Set<string>();
	/** Subscribed to in this session, newest first: the server will list them first too. */
	#added = $state.raw<string[]>([]);
	#loading: Promise<void> | undefined;
	#loaded = $state(false);
	#error = $state<string | null>(null);

	/** Whether what is held belongs to the account signed in now. Reading changes nothing. */
	get #mine() {
		return !!session.did && this.#did === session.did;
	}
	/** Whether the reader's records have been read. */
	get loaded() {
		return this.#mine && this.#loaded;
	}
	get error() {
		return this.#mine ? this.#error : null;
	}

	/** Forget everything: the account on screen changed, or left. */
	clear() {
		this.#did = null;
		this.#records.clear();
		this.#busy.clear();
		this.#writing.clear();
		this.#added = [];
		this.#loading = undefined;
		this.#loaded = false;
		this.#error = null;
	}

	/** Start over for another account. Only from `load` and `set`, never while rendering. */
	#own() {
		const did = session.did ?? null;
		if (did !== this.#did) {
			this.clear();
			this.#did = did;
		}
		return did;
	}

	/** Read the reader's subscriptions, once per account; again with `force`. */
	load(force = false): Promise<void> {
		const did = this.#own();
		if (!did || (this.#loaded && !force)) return Promise.resolve();
		this.#error = null;
		this.#loading ??= (async () => {
			try {
				const records: Listed[] = [];
				let cursor: string | undefined;
				while (records.length < MOST) {
					const page = await get('com.atproto.repo.listRecords', {
						repo: did,
						collection: SUBSCRIPTION_COLLECTION,
						limit: 100,
						cursor
					});
					records.push(...page.records);
					cursor = page.cursor;
					if (!cursor || !page.records.length) break;
				}
				if (session.did !== did) return;
				// What was changed here while the list was on its way stands.
				const changing = new Set(this.#writing);
				for (const key of [...this.#records.keys()])
					if (!changing.has(key)) this.#records.delete(key);
				for (const [subject, keys] of bySubject(records))
					if (!changing.has(subject)) this.#records.set(subject, keys);
				this.#loaded = true;
				this.#error = null;
			} catch (error) {
				if (session.did === did) this.#error = errorMessage(error);
			} finally {
				this.#loading = undefined;
			}
		})();
		return this.#loading;
	}

	has(publication: string): boolean {
		return this.#mine && this.#records.has(publication);
	}
	/**
	 * Publications subscribed to, newest subscription first: those made in this session, then
	 * the rest as the reader's server lists them.
	 */
	get publications(): string[] {
		if (!this.#mine) return [];
		const added = this.#added.filter((uri) => this.#records.has(uri));
		return [...added, ...[...this.#records.keys()].filter((uri) => !added.includes(uri))];
	}

	/**
	 * Subscribe or unsubscribe. Shown at once and taken back, with a notice, if saving fails.
	 * One change per publication at a time, and none before the reader's records are known: a
	 * second click, or a click made early, writes no second record.
	 */
	async set(publication: string, on: boolean): Promise<void> {
		if (!session.require()) return;
		const did = this.#own()!;
		if (this.#busy.has(publication)) return;
		this.#busy.add(publication);
		try {
			if (!this.#loaded) await this.load();
			if (session.did !== did) return;
			if (!this.#loaded) return void toast(this.#error ?? 'Could not save this');
			const existing = this.#records.get(publication) ?? [];
			this.#writing.add(publication);
			if (on) {
				if (existing.length) return;
				this.#records.set(publication, [PENDING]);
				this.#added = [publication, ...this.#added.filter((uri) => uri !== publication)];
				try {
					const made = await createRecord(SUBSCRIPTION_COLLECTION, {
						publication,
						createdAt: new Date().toISOString()
					});
					if (session.did === did)
						this.#records.set(publication, [parseAtUri(made.uri)?.rkey ?? PENDING]);
				} catch (error) {
					if (session.did !== did) return;
					this.#records.delete(publication);
					this.#added = this.#added.filter((uri) => uri !== publication);
					toast(errorMessage(error));
				}
			} else {
				if (!existing.length) return;
				this.#records.delete(publication);
				const left = existing.filter((key) => key !== PENDING);
				try {
					while (left.length) {
						await deleteRecord(`at://${did}/${SUBSCRIPTION_COLLECTION}/${left[0]}`);
						left.shift();
					}
				} catch (error) {
					if (session.did !== did) return;
					// Those not removed are still there.
					this.#records.set(publication, left);
					toast(errorMessage(error));
				}
			}
		} finally {
			this.#writing.delete(publication);
			this.#busy.delete(publication);
		}
	}
}

export const subscriptions = new Subscriptions();
onAccountChange(() => subscriptions.clear());
