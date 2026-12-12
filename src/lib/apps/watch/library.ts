import {
	isCanonicalResourceUri,
	isCid,
	isTid,
	parseCanonicalResourceUri
} from '@atcute/lexicons/syntax';
import * as TID from '@atcute/tid';
import {
	LIST_COLLECTION,
	LIST_ITEM_COLLECTION,
	REVIEW_COLLECTION,
	buildListItemRecord,
	buildReviewRecord,
	planRating,
	planWatchlist,
	type PopfeedReview,
	type PopfeedListItem,
	type WatchRecord
} from '@atmo-dev/kit/watch-data';
import { get, post, requestAccount, waitForAuth } from '#lib/api.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { valid, type Title, type Values } from './records.js';

type Collection = keyof Values;
type Value = Values[Collection];
type Entry = WatchRecord<Value>;
type Snapshot = { commit: string; records: Map<string, Entry> };
export type Change = { rating: number } | { selected: boolean };
export class WatchConflict extends Error {}

function check(ok: unknown): asserts ok {
	if (!ok) throw new Error('Unconfirmed Watch state');
}

function context(snapshot: Snapshot, did: string, media: Title) {
	check(Number.isSafeInteger(media.tmdbId) && media.tmdbId > 0);
	const lists: WatchRecord<Values[typeof LIST_COLLECTION]>[] = [];
	const reviews: WatchRecord<PopfeedReview>[] = [];
	const items: WatchRecord<PopfeedListItem>[] = [];
	for (const { uri, cid, value } of snapshot.records.values()) {
		if (value.$type === LIST_COLLECTION) {
			lists.push({ uri, cid, value });
			continue;
		}
		if (value.creativeWorkType !== media.creativeWorkType) continue;
		const { tmdbId, seasonNumber, episodeNumber } = value.identifiers;
		if (Number(tmdbId) !== media.tmdbId) continue;
		check(
			tmdbId === String(media.tmdbId) && seasonNumber === undefined && episodeNumber === undefined
		);
		if (value.$type === REVIEW_COLLECTION) reviews.push({ uri, cid, value });
		else items.push({ uri, cid, value });
	}
	const now = Date.now();
	const today = new Date(now - new Date(now).getTimezoneOffset() * 60000)
		.toISOString()
		.slice(0, 10);
	// Never let a foreign poster replace the user's own choice.
	return {
		did,
		lists,
		items,
		reviews,
		now,
		today,
		media: { creativeWorkType: media.creativeWorkType, tmdbId: media.tmdbId }
	};
}

export function view(snapshot: Snapshot, did: string, media: Title) {
	const input = context(snapshot, did, media);
	const latest = input.reviews
		.filter((r) => r.value.rating > 0)
		.sort(
			(a, b) =>
				Date.parse(b.value.createdAt) - Date.parse(a.value.createdAt) || (a.uri < b.uri ? 1 : -1)
		)[0];
	return {
		rating: latest?.value.rating ?? 0,
		selected: planWatchlist({ ...input, selected: true }).kind === 'none'
	};
}

type Mutation = { uri: string; value?: Value; previous?: Entry };
function mutations(snapshot: Snapshot, did: string, media: Title, change: Change) {
	const input = context(snapshot, did, media);
	const writes: Mutation[] = [];
	function save(value: Value, previous?: Entry) {
		check(valid(value.$type, value));
		const uri = previous?.uri ?? `at://${did}/${value.$type}/${TID.now()}`;
		check(previous ? previous.value.$type === value.$type : !snapshot.records.has(uri));
		writes.push({ uri, value, previous });
		return uri;
	}
	function remove(previous: Entry) {
		writes.push({ uri: previous.uri, previous });
	}
	function prepare(existing?: PopfeedReview | PopfeedListItem) {
		const owned = [...input.reviews, ...input.items].find(
			({ value }) => value.title?.trim() && value.genres?.length
		)?.value;
		const title = existing?.title?.trim() ? existing.title : (owned?.title ?? media.title);
		const genres = existing?.genres ?? owned?.genres ?? media.genres;
		if (!genres || !title.trim())
			throw new WatchConflict('Title details are missing. Try atmo.watch.');
		return {
			media: { ...input.media, posterUrl: existing ? undefined : media.posterUrl },
			metadata: {
				title,
				genres,
				backdrop: null,
				releaseDate: existing ? undefined : (owned?.releaseDate ?? media.releaseDate)
			},
			existing
		};
	}
	if ('selected' in change) {
		const plan = planWatchlist({ ...input, ...change });
		if (plan.kind === 'conflict')
			throw new WatchConflict('This watchlist entry has extra data. Manage it on atmo.watch.');
		if (plan.kind === 'remove') plan.items.forEach(remove);
		if (plan.kind === 'create' || plan.kind === 'add') {
			// No separate create/reload race: list and membership commit together or neither does.
			const listUri = plan.kind === 'create' ? save(plan.record) : plan.list.uri;
			const listType = plan.kind === 'create' ? plan.record.listType : plan.list.value.listType;
			save(
				buildListItemRecord({
					...prepare(),
					listUri,
					listType,
					addedAt: new Date(input.now).toISOString()
				})
			);
		}
	} else {
		const plan = planRating({ ...input, ...change });
		if (plan.conflict)
			throw new WatchConflict(
				plan.conflict === 'list-type'
					? 'The watched list has a different type.'
					: 'This entry has extra data. Manage it on atmo.watch.'
			);
		const existing = plan.target?.value;
		if (plan.review)
			save(
				buildReviewRecord({ ...prepare(existing), poster: plan.poster, log: plan.review }),
				existing?.$type === REVIEW_COLLECTION ? plan.target : undefined
			);
		if (plan.watched) {
			const { list, addedAt, completedAt } = plan.watched;
			const listUri = 'uri' in list ? list.uri : save(list);
			const listType = 'uri' in list ? list.value.listType : list.listType;
			save(
				buildListItemRecord({
					...prepare(existing),
					poster: plan.poster,
					listUri,
					listType,
					addedAt,
					completedAt
				})
			);
		}
		plan.remove.forEach(remove);
	}
	return writes;
}

const APPLY = 'com.atproto.repo.applyWrites';
class Library {
	#snapshot?: Snapshot;
	#loading?: Promise<Snapshot>;
	#busy = false;
	constructor(readonly did: string) {}

	#check() {
		check(current === this && requestAccount() === this.did);
	}

	async #head() {
		this.#check();
		const { cid } = await get(
			'com.atproto.sync.getLatestCommit',
			{ did: this.did },
			{ account: this.did, signal: AbortSignal.timeout(10000) }
		);
		this.#check();
		check(isCid(cid));
		return cid;
	}

	async #read() {
		await waitForAuth();
		const commit = await this.#head();
		if (this.#snapshot?.commit === commit) return this.#snapshot;
		const records = new Map<string, Entry>();
		await Promise.all(
			([LIST_COLLECTION, LIST_ITEM_COLLECTION, REVIEW_COLLECTION] as const).map(
				async (collection) => {
					const seen = new Set<string>();
					let cursor: string | undefined;
					do {
						this.#check();
						const result = await get(
							'com.atproto.repo.listRecords',
							{ repo: this.did, collection, limit: 100, cursor },
							{ account: this.did, signal: AbortSignal.timeout(10000) }
						);
						this.#check();
						check(Array.isArray(result.records));
						for (const { uri, cid, value } of result.records) {
							check(isCanonicalResourceUri(uri) && isCid(cid) && !records.has(uri));
							const parsed = parseCanonicalResourceUri(uri);
							check(
								parsed.repo === this.did && parsed.collection === collection && isTid(parsed.rkey)
							);
							check(valid(collection, value));
							records.set(uri, { uri, cid, value });
						}
						cursor = result.cursor;
						if (cursor === undefined) break;
						check(typeof cursor === 'string' && cursor && !seen.has(cursor) && seen.size < 99);
						seen.add(cursor);
					} while (cursor);
				}
			)
		);
		check((await this.#head()) === commit);
		return (this.#snapshot = { commit, records });
	}

	load() {
		if (this.#busy) return Promise.reject(new Error('Saving'));
		return (this.#loading ??= this.#read().finally(() => (this.#loading = undefined)));
	}

	async change(snapshot: Snapshot, media: Title, change: Change) {
		this.#check();
		check(!this.#busy && !this.#loading && snapshot === this.#snapshot);
		const changes = mutations(snapshot, this.did, media, change);
		if (!changes.length) return snapshot;
		const writes = changes.map(({ uri, value, previous }) => {
			const { collection, rkey } = parseCanonicalResourceUri(uri);
			check(!previous || snapshot.records.get(uri)?.cid === previous.cid);
			const kind = !value ? 'delete' : previous ? 'update' : 'create';
			return { $type: `${APPLY}#${kind}`, collection, rkey, value };
		});
		// applyWrites has no per-record swapRecord. Its whole-repo CID precondition covers
		// every checked record (and absence), including the list and any duplicate markers.
		// Never fall back to sequential writes or replay an uncertain clear on an older rating.
		this.#busy = true;
		this.#snapshot = undefined;
		try {
			const { commit, results } = await post(
				APPLY,
				{ repo: this.did, swapCommit: snapshot.commit, writes },
				{ account: this.did, signal: AbortSignal.timeout(20000) }
			);
			this.#check();
			check(
				isCid(commit?.cid) && commit.cid !== snapshot.commit && results?.length === writes.length
			);
			const records = new Map(snapshot.records);
			for (const [i, { uri, value }] of changes.entries()) {
				const result = results[i];
				check(result.$type === `${writes[i].$type}Result`);
				if (!value) records.delete(uri);
				else {
					check('uri' in result && result.uri === uri && isCid(result.cid));
					records.set(uri, { uri, cid: result.cid, value });
				}
			}
			return (this.#snapshot = { commit: commit.cid, records });
		} finally {
			this.#busy = false;
		}
	}
}

let current: Library | undefined;
onAccountChange(() => (current = undefined));
export function libraryFor(did: string) {
	if (current?.did !== did) current = new Library(did);
	return current;
}
