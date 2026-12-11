import type { AppBskyActorDefs } from '@atcute/bluesky';
import * as TID from '@atcute/tid';
import { createRecord } from '#lib/actions.js';
import { ApiError, get, post, requestAccount, waitForAuth } from '#lib/api.js';
import { postUi, profileListed } from '#lib/moderation.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { session } from '#lib/state/session.svelte.js';
import { currentAuthor } from '#lib/state/shadow.svelte.js';
import { parseAtUri } from '#lib/util/uri.js';

// grainsocial/grain: lexicons/social/grain/{gallery/getGalleries,comment/getThread,
// favorite/favorite,comment/comment}. Grain does not allow browser CORS. The existing
// transition:generic covers PDS proxy queries and both public repo collections.
const proxy = 'did:web:grain.social#grain_appview';
const FAVORITE = 'social.grain.favorite';
const COMMENT = 'social.grain.comment';
type View = {
	uri: string;
	space?: string;
	privateSpace?: string;
	viewer?: { fav?: string };
	favCount?: number;
	commentCount?: number;
};
type Comment = {
	uri: string;
	text: string;
	createdAt: string;
	author: { did: string };
	muted?: boolean;
	space?: string;
};
type Thread = { comments: Comment[]; totalCount?: number; cursor?: string; space?: string };
type Row = {
	uri: string;
	text: string;
	createdAt: string;
	author: AppBskyActorDefs.ProfileViewDetailed;
};

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
export function validComment(text: string) {
	return (
		!!text.trim() &&
		new TextEncoder().encode(text).length <= 3000 &&
		Array.from(segmenter.segment(text)).length <= 300
	);
}

export function visibleComment({ uri, text, createdAt, author }: Row) {
	const profile = currentAuthor(author);
	if (!session.prefsReady || !profileListed(profile, session.moderation)) return false;
	const ui = postUi(
		{
			uri,
			cid: '',
			author: profile,
			labels: [],
			indexedAt: createdAt,
			record: { $type: 'app.bsky.feed.post', text, createdAt }
		},
		'list',
		session.moderation
	);
	return !ui.filters.length && !ui.blurs.length;
}

function message(e: unknown, fallback: string) {
	return e instanceof ApiError && (e.status === 401 || e.status === 403)
		? 'Your account couldn’t access Grain. Check your permissions.'
		: fallback;
}

// Only visible cards ask, together, for counts and the viewer's existing favorite.
const states = new Map<string, GalleryActions>();
onAccountChange(() => {
	states.clear();
	batch = undefined;
});
export function galleryActions(uri: string, did: string) {
	const key = `${did}/${uri}`;
	let state = states.get(key);
	if (!state) states.set(key, (state = new GalleryActions(uri, did)));
	return state;
}

let batch: { did: string; uris: string[]; views: Promise<View[]> } | undefined;
function viewsFor(uri: string, did: string) {
	if (!batch || batch.did !== did || batch.uris.length >= 25) {
		const uris: string[] = [];
		// Observer callbacks run separately, with microtasks in between.
		const views = new Promise<void>((resolve) => setTimeout(resolve)).then(async () => {
			if (batch?.uris === uris) batch = undefined;
			if (requestAccount() !== did) throw new Error();
			const data = (await get(
				'social.grain.gallery.getGalleries' as never,
				{ uris },
				{ proxy, signal: AbortSignal.timeout(10000) }
			)) as { galleries: View[] };
			return data.galleries;
		});
		batch = { did, uris, views };
	}
	batch.uris.push(uri);
	return batch.views;
}

class GalleryActions {
	favorite = $state<string>();
	likes = $state(0);
	count = $state(0);
	ready = $state(false);
	summaryFailed = $state(false);
	liking = $state(false);
	loading = $state(false);
	posting = $state(false);
	rows = $state.raw<Row[]>([]);
	cursor = $state<string>();
	loaded = $state(false);
	refreshFailed = $state(false);
	#threadAt = 0;
	#local = new Map<string, Row>();
	error = $state('');
	#readers = 0;
	#expiry?: ReturnType<typeof setTimeout>;
	#checkedAt = 0;
	#reading?: Promise<void>;
	#likeKey?: string;
	#retry?: { text: string; rkey: string };

	constructor(
		readonly uri: string,
		readonly did: string
	) {}
	get active() {
		return (
			this.did === session.did &&
			this.did === requestAccount() &&
			states.get(`${this.did}/${this.uri}`) === this
		);
	}

	// Keep optimistic state across virtualized row remounts, but not every thread
	// ever visited during a long session.
	retain() {
		clearTimeout(this.#expiry);
		this.#readers++;
		return () => {
			if (--this.#readers) return;
			this.#expiry = setTimeout(() => {
				if (this.active) states.delete(`${this.did}/${this.uri}`);
			}, 120_000);
		};
	}

	load() {
		if (this.#reading) return this.#reading;
		this.summaryFailed = false;
		return (this.#reading = this.#summary()
			.catch((error) => {
				this.summaryFailed = true;
				throw error;
			})
			.finally(() => (this.#reading = undefined)));
	}
	async #summary() {
		await waitForAuth();
		if (!this.active || (this.ready && Date.now() - this.#checkedAt < 120_000)) return;
		const target = parseAtUri(this.uri);
		if (!target?.repo.startsWith('did:') || target.collection !== 'social.grain.gallery')
			throw new Error();
		const view = (await viewsFor(this.uri, this.did)).find((v) => v.uri === this.uri);
		if (!this.active || !view || view.space || view.privateSpace) throw new Error();
		const fav = view.viewer?.fav;
		if (fav !== undefined) {
			const record = parseAtUri(fav);
			if (record?.repo !== this.did || record.collection !== FAVORITE) throw new Error();
		}
		this.favorite = fav;
		this.likes = view.favCount ?? 0;
		if (!this.loaded) this.count = view.commentCount ?? 0;
		this.#checkedAt = Date.now();
		this.ready = true;
	}

	async setFavorite(wanted: boolean) {
		if (this.liking) return;
		this.liking = true;
		try {
			await this.load();
			if (!this.active || !this.ready) return;
			// A delayed or expired summary may already satisfy the displayed action.
			const before = this.favorite;
			if (!!before === wanted) return;
			const count = this.likes;
			this.likes = Math.max(0, count + (before ? -1 : 1));
			this.favorite = before ? undefined : 'pending';
			try {
				if (before) {
					const params = { repo: this.did, collection: FAVORITE, rkey: parseAtUri(before)!.rkey };
					// Never let an index response cause deletion of a different favorite.
					const { value, cid } = await get('com.atproto.repo.getRecord', params);
					if (!this.active || !cid || value.subject !== this.uri) throw new Error();
					await post('com.atproto.repo.deleteRecord', { ...params, swapRecord: cid });
				} else {
					const { uri } = await createRecord(
						FAVORITE,
						{ subject: this.uri, createdAt: new Date().toISOString() },
						(this.#likeKey ??= TID.now())
					);
					this.favorite = uri;
					this.#likeKey = undefined;
				}
				this.#checkedAt = Date.now();
			} catch (e) {
				this.likes = count;
				this.favorite = before;
				throw e;
			}
		} catch (e) {
			if (this.active) return message(e, 'Couldn’t update your like. Try again.');
		} finally {
			this.liking = false;
		}
	}

	async comments(more = false) {
		if (this.loading || this.posting) return;
		if (
			more
				? !this.cursor || this.refreshFailed
				: this.loaded && Date.now() - this.#threadAt < 30_000
		)
			return;
		this.loading = true;
		this.error = '';
		try {
			await this.load();
			if (!this.active || !this.ready) return;
			const page = (await get(
				'social.grain.comment.getThread' as never,
				{ subject: this.uri, limit: 25, cursor: more ? this.cursor : undefined },
				{ proxy, signal: AbortSignal.timeout(10000) }
			)) as Thread;
			if (!this.active || page.space) throw new Error();
			const received = page.comments.slice(0, 25);
			const comments = received.filter((c) => {
				const record = parseAtUri(c.uri);
				return (
					!c.muted &&
					!c.space &&
					record?.collection === COMMENT &&
					record.repo === c.author?.did &&
					typeof c.text === 'string'
				);
			});
			const actors = [...new Set(comments.map((c) => c.author.did))];
			const { profiles } = actors.length
				? await get('app.bsky.actor.getProfiles', { actors })
				: { profiles: [] };
			if (!this.active) return;
			// A refreshed first page replaces the old thread, including all later pages.
			// Give a newly posted comment time to reach Grain, but once indexed (even
			// muted) it is entirely under the server's control again.
			const rows = new Map<string, Row>();
			if (more) {
				for (const row of this.rows) if (!this.#local.has(row.uri)) rows.set(row.uri, row);
			}
			for (const { uri } of received) {
				this.#local.delete(uri);
				rows.delete(uri);
			}
			for (const [uri, row] of this.#local) {
				if (Date.now() - Date.parse(row.createdAt) >= 120_000) this.#local.delete(uri);
			}
			for (const { uri, text, createdAt, author } of comments) {
				const profile = profiles.find((p) => p.did === author.did);
				if (profile) rows.set(uri, { uri, text, createdAt, author: profile });
			}
			this.rows = [...rows.values(), ...this.#local.values()];
			this.cursor = page.cursor;
			if (page.totalCount !== undefined)
				this.count = page.totalCount + (page.cursor ? 0 : this.#local.size);
			if (!more) this.#threadAt = Date.now();
			this.loaded = true;
			this.refreshFailed = false;
		} catch (e) {
			this.refreshFailed = !more;
			this.error = message(e, 'Couldn’t load comments.');
		} finally {
			this.loading = false;
		}
	}

	async comment(text: string) {
		text = text.trim();
		if (
			!this.active ||
			!this.loaded ||
			this.refreshFailed ||
			this.loading ||
			this.posting ||
			!validComment(text)
		)
			return false;
		this.posting = true;
		this.error = '';
		this.count++;
		const createdAt = new Date().toISOString();
		// Reuse the key on an ambiguous failure rather than publishing twice.
		const rkey = this.#retry?.text === text ? this.#retry.rkey : TID.now();
		try {
			const { uri } = await createRecord(COMMENT, { subject: this.uri, text, createdAt }, rkey);
			if (!this.active) return false;
			this.#retry = undefined;
			if (session.profile?.did === this.did) {
				const row = { uri, text, createdAt, author: session.profile };
				this.#local.set(uri, row);
				this.rows = [...this.rows, row];
			}
			return true;
		} catch (e) {
			this.#retry = { text, rkey };
			this.count--;
			this.error = message(e, 'Couldn’t post your comment. Try again.');
			return false;
		} finally {
			this.posting = false;
		}
	}
}
