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
	isWatchlist,
	planRating,
	planWatchlist,
	type PopfeedReview,
	type PopfeedListItem,
	type WatchRecord
} from '@atmo-dev/kit/watch-data';
import { get, post, requestAccount, waitForAuth } from '#lib/api.js';
import { onAccountChange } from '#lib/state/account-change.js';
import {
	actionable,
	canonicalId,
	couldAffect,
	proposal,
	safePoster,
	valid,
	type Title,
	type Values
} from './records.js';

type Collection = keyof Values;
type Value = Values[Collection];
type Entry = WatchRecord<Value>;
type InvalidEntry = { uri: string; cid: string; invalid: Collection; value: unknown };
type Snapshot = { commit: string; records: Map<string, Entry | InvalidEntry> };
export type Change = (
	{ rating: number; text?: string; spoilers?: boolean } | { selected: boolean }
) & { confirmation?: string; poster?: Blob; omitArtwork?: boolean };
export class WatchConflict extends Error {}

function check(ok: unknown): asserts ok {
	if (!ok) throw new Error('Unconfirmed Watch state');
}

function context(snapshot: Snapshot, did: string, media: Title) {
	check(actionable(media));
	const lists: WatchRecord<Values[typeof LIST_COLLECTION]>[] = [];
	const reviews: WatchRecord<PopfeedReview>[] = [];
	const items: WatchRecord<PopfeedListItem>[] = [];
	// Keep conflicts in the shared snapshot, including after a successful write
	// to another title. Both preview and commit must check the same records.
	for (const entry of snapshot.records.values()) {
		if ('invalid' in entry) {
			if (couldAffect(entry.invalid, entry.value, media))
				throw new WatchConflict('An incompatible library entry may affect this title.');
			continue;
		}
		const { uri, cid, value } = entry;
		if (value.$type === LIST_COLLECTION) {
			lists.push({ uri, cid, value });
			continue;
		}
		if (value.creativeWorkType !== media.creativeWorkType) continue;
		const { tmdbId, imdbId, seasonNumber, episodeNumber, tmdbTvSeriesId } = value.identifiers;
		// A validated IMDb-only title has no Watch key. Never treat a present
		// but malformed TMDB ID (or a series/episode reference) as absent.
		if (
			tmdbId === undefined &&
			imdbId &&
			/^tt[0-9]+$/.test(imdbId) &&
			seasonNumber === undefined &&
			episodeNumber === undefined &&
			tmdbTvSeriesId === undefined
		)
			continue;
		if (!canonicalId(tmdbId)) throw new WatchConflict('A library entry has an unclear title ID.');
		if (tmdbId !== String(media.tmdbId)) continue;
		check(
			seasonNumber === undefined && episodeNumber === undefined && tmdbTvSeriesId === undefined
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

// Never mix reviewer metadata into existing library entries. Only a genuinely
// new work can use the proposal, confirmed against this panel and snapshot.
function destination(input: ReturnType<typeof context>, media: Title) {
	const records = [...input.reviews, ...input.items].map(({ value }) => value);
	if (!records.length) {
		const details = proposal(media);
		if (!details) throw new WatchConflict('This review is missing reliable title details.');
		return {
			...details,
			confirmation: JSON.stringify([media.actionKey, details]),
			poster: undefined,
			posterUrl: details.blobImage ? undefined : details.artwork
		};
	}
	const title = records.find((value) => value.title?.trim())?.title?.trim();
	if (!title) throw new WatchConflict('This title is not verified in your library.');
	const normalize = (text: string) => text.trim().normalize('NFC').toLowerCase();
	const releaseDate = records.find((value) => value.releaseDate)?.releaseDate;
	const year = releaseDate?.slice(0, 4);
	if (
		normalize(title) !== normalize(media.title) ||
		(year && media.year && year !== media.year) ||
		records.some(
			(value) =>
				!value.title?.trim() ||
				normalize(value.title) !== normalize(title) ||
				(value.releaseDate && value.releaseDate.slice(0, 4) !== year)
		)
	)
		throw new WatchConflict(
			`Title mismatch. Your library lists “${title}”${year ? ` (${year})` : ''}.`
		);
	const genres = records.find(
		(value) => value.genres?.length && value.genres.every((genre) => genre.trim())
	)?.genres;
	const poster = records.find((value) => value.poster)?.poster;
	const posterUrl = safePoster(records.find((value) => safePoster(value.posterUrl))?.posterUrl);
	return {
		title,
		genres,
		releaseDate,
		year,
		poster,
		posterUrl,
		confirmation: undefined,
		artwork: undefined,
		blobImage: false
	};
}

function checkWatchlist(input: ReturnType<typeof context>) {
	const other = input.media.creativeWorkType === 'movie' ? 'tv_show_watchlist' : 'movie_watchlist';
	const lists = input.lists.filter(({ value }) => isWatchlist(value) && value.listType !== other);
	const list = lists[0]?.value;
	if (
		lists.length > 1 ||
		(list &&
			(!list.listType ||
				list.ordered ||
				list.itemOrder?.length ||
				!['Watchlist', 'Show Watchlist'].includes(list.name)))
	)
		throw new WatchConflict('Custom or multiple watchlists. Use the app that created them.');
}

export function view(snapshot: Snapshot, did: string, media: Title) {
	const input = context(snapshot, did, media);
	const { title, year, genres, confirmation, artwork, blobImage } = destination(input, media);
	const latest = input.reviews
		.filter((r) => r.value.rating > 0)
		.sort(
			(a, b) =>
				Date.parse(b.value.createdAt) - Date.parse(a.value.createdAt) || (a.uri < b.uri ? 1 : -1)
		)[0];
	return {
		title,
		year,
		genres,
		confirmation,
		artwork,
		blobImage,
		written: input.reviews.some(({ value }) => value.text?.trim()),
		rating: latest?.value.rating ?? 0,
		selected: planWatchlist({ ...input, selected: true }).kind === 'none'
	};
}

type Mutation = { uri: string; value?: Value; previous?: Entry };
function mutations(snapshot: Snapshot, did: string, media: Title, change: Change) {
	const input = context(snapshot, did, media);
	const details = destination(input, media);
	if (
		details.confirmation !== change.confirmation ||
		(details.confirmation && ('rating' in change ? !change.rating : !change.selected))
	)
		throw new WatchConflict('Confirm the title details before saving.');
	if (details.blobImage && !change.omitArtwork && !change.poster)
		throw new WatchConflict('Check the poster before saving.');
	if (
		change.poster &&
		(change.omitArtwork ||
			!details.blobImage ||
			change.poster.type !== 'image/jpeg' ||
			!change.poster.size ||
			change.poster.size > 2000000)
	)
		throw new WatchConflict('Could not verify the poster.');
	const writes: Mutation[] = [];
	function save(value: Value, previous?: Entry) {
		// Kit requires genres in LogMetadata; the Lexicon does not. Do not invent them.
		if (value.$type !== LIST_COLLECTION && !details.genres && !value.genres?.length)
			delete value.genres;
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
		const title = existing?.title ?? details.title;
		const genres = existing?.genres ?? details.genres ?? [];
		if (genres.some((genre) => !genre.trim()))
			throw new WatchConflict('Your library is missing title details.');
		return {
			media: {
				...input.media,
				posterUrl:
					existing || (details.confirmation && change.omitArtwork) ? undefined : details.posterUrl
			},
			poster: existing ? existing.poster : details.poster,
			metadata: {
				title,
				genres,
				backdrop: null,
				releaseDate: existing ? undefined : details.releaseDate
			},
			existing
		};
	}
	if ('selected' in change) {
		checkWatchlist(input);
		const plan = planWatchlist({ ...input, selected: change.selected });
		if (plan.kind === 'conflict')
			throw new WatchConflict('This watchlist entry has extra data. Use the app that created it.');
		if (plan.kind === 'remove') {
			const item = plan.items[0].value;
			if (
				plan.items.length !== 1 ||
				(item.listType !== undefined &&
					item.listType !==
						input.lists.find((list) => list.uri === item.listUri)?.value.listType) ||
				Object.keys(item.identifiers).some((key) => !['$type', 'tmdbId', 'imdbId'].includes(key))
			)
				throw new WatchConflict(
					'Multiple entries or extra details. Use the app that created them.'
				);
			remove(plan.items[0]);
		}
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
		const plan = planRating({ ...input, rating: change.rating });
		if (plan.conflict)
			throw new WatchConflict(
				plan.conflict === 'list-type'
					? 'The watched list has a different type.'
					: 'This entry has extra data. Use the app that created it.'
			);
		const existing = plan.target?.value;
		const text = change.text?.trim();
		if (text) {
			if (
				!change.rating ||
				!plan.review ||
				input.reviews.some(({ value }) => value.text?.trim() || value.facets?.length) ||
				new TextEncoder().encode(text).length > 100000
			)
				throw new WatchConflict('Cannot replace an existing review or save this text.');
			plan.review = { ...plan.review, text, containsSpoilers: change.spoilers === true };
		}
		if (plan.review)
			save(
				buildReviewRecord({ ...prepare(existing), log: plan.review }),
				existing?.$type === REVIEW_COLLECTION ? plan.target : undefined
			);
		if (plan.watched) {
			const { list, addedAt, completedAt } = plan.watched;
			const listUri = 'uri' in list ? list.uri : save(list);
			const listType = 'uri' in list ? list.value.listType : list.listType;
			save(
				buildListItemRecord({
					...prepare(existing),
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

	#options(timeout: number, signal?: AbortSignal) {
		const limit = AbortSignal.timeout(timeout);
		return {
			account: this.did,
			current: () => current === this,
			signal: signal ? AbortSignal.any([signal, limit]) : limit
		};
	}

	async #head(signal: AbortSignal) {
		this.#check();
		const { cid } = await get(
			'com.atproto.sync.getLatestCommit',
			{ did: this.did },
			this.#options(10000, signal)
		);
		this.#check();
		check(isCid(cid));
		return cid;
	}

	async #read() {
		await waitForAuth();
		const scan = new AbortController();
		const deadline = setTimeout(() => scan.abort(), 30000);
		try {
			return await this.#scan(scan.signal);
		} catch (error) {
			if (scan.signal.aborted || (error instanceof Error && error.name === 'TimeoutError'))
				throw new WatchConflict('Library took too long to load. Try again later.');
			throw error;
		} finally {
			clearTimeout(deadline);
			scan.abort();
		}
	}

	async #scan(signal: AbortSignal) {
		const commit = await this.#head(signal);
		if (this.#snapshot?.commit === commit) return this.#snapshot;
		const records: Snapshot['records'] = new Map();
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
							this.#options(10000, signal)
						);
						this.#check();
						signal.throwIfAborted();
						check(Array.isArray(result.records) && result.records.length <= 100);
						for (const { uri, cid, value } of result.records) {
							check(isCanonicalResourceUri(uri) && isCid(cid) && !records.has(uri));
							const parsed = parseCanonicalResourceUri(uri);
							check(
								parsed.repo === this.did && parsed.collection === collection && isTid(parsed.rkey)
							);
							records.set(
								uri,
								valid(collection, value)
									? { uri, cid, value }
									: { uri, cid, value, invalid: collection }
							);
						}
						cursor = result.cursor;
						if (cursor === undefined) break;
						if (seen.size >= 99)
							throw new WatchConflict('Library too large to load here. Open atmo.watch.');
						check(typeof cursor === 'string' && cursor && !seen.has(cursor));
						seen.add(cursor);
					} while (cursor);
				}
			)
		);
		check((await this.#head(signal)) === commit);
		signal.throwIfAborted();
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
			// A CDN preview is re-encoded by the panel. Only attach a fresh blob
			// returned by this viewer's PDS, never the source author's reference.
			if (change.poster) {
				const { blob } = await post(
					'com.atproto.repo.uploadBlob',
					change.poster,
					this.#options(15000)
				);
				this.#check();
				check(
					blob?.$type === 'blob' &&
						blob.mimeType === change.poster.type &&
						blob.size === change.poster.size &&
						isCid(blob.ref?.$link)
				);
				for (const { value } of changes)
					if (value && value.$type !== LIST_COLLECTION) {
						value.poster = {
							$type: 'blob',
							mimeType: blob.mimeType,
							size: blob.size,
							ref: { $link: blob.ref.$link }
						};
						check(valid(value.$type, value));
					}
			}
			const { commit, results } = await post(
				APPLY,
				{ repo: this.did, swapCommit: snapshot.commit, writes },
				this.#options(20000)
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
