import type { AppBskyActorDefs } from '@atcute/bluesky';
import {
	batchGrainSummaries,
	GrainActions,
	type GrainComment,
	type GrainSummary,
	type GrainThread
} from '@atmo-dev/kit/grain';
import { untrack } from 'svelte';
import { ApiError, get, requestAccount, waitForAuth } from '#lib/api.js';
import { viewerRecords } from '#lib/apps/viewer-records.js';
import { postUi, profileListed } from '#lib/moderation.js';
import { onAccountChange } from '#lib/state/account-change.js';
import { session } from '#lib/state/session.svelte.js';
import { currentAuthor } from '#lib/state/shadow.svelte.js';

export { validGrainComment as validComment } from '@atmo-dev/kit/grain';
type Profile = AppBskyActorDefs.ProfileViewDetailed;

function visibleComment({ uri, text, createdAt, author }: GrainComment<Profile>) {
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

// Grain does not allow browser CORS. Use the authenticated PDS proxy.
const proxy = 'did:web:grain.social#grain_appview';
const states = new Map<string, GalleryActions>();
const batches = new Map<string, ReturnType<typeof batchGrainSummaries>>();
onAccountChange(() => {
	states.clear();
	batches.clear();
});
function summaries(did: string) {
	const existing = batches.get(did);
	if (existing) return existing;
	const batch = batchGrainSummaries(async (uris) => {
		const current = () =>
			batches.get(did) === batch && session.did === did && requestAccount() === did;
		const data = (await get(
			'social.grain.gallery.getGalleries' as never,
			{ uris },
			{
				proxy,
				current,
				signal: AbortSignal.timeout(10_000)
			}
		)) as { galleries: GrainSummary[] };
		return data.galleries;
	});
	batches.set(did, batch);
	return batch;
}
export function galleryActions(uri: string, did: string) {
	const key = `${did}/${uri}`;
	let state = states.get(key);
	if (!state) states.set(key, (state = new GalleryActions(uri, did)));
	return state;
}

class GalleryActions {
	#actions: GrainActions<Profile>;
	#current: () => boolean;
	#revision = $state(0);
	error = $state('');
	#readers = 0;
	#expiry?: ReturnType<typeof setTimeout>;

	constructor(
		readonly uri: string,
		readonly did: string
	) {
		const pds = viewerRecords(
			did,
			() => session.did === did && states.get(`${did}/${uri}`) === this
		);
		this.#current = pds.current;
		this.#actions = new GrainActions<Profile>(uri, {
			...pds,
			changed: () => untrack(() => this.#revision++),
			summary: summaries(did),
			thread: (input) =>
				get('social.grain.comment.getThread' as never, input, {
					proxy,
					current: pds.current,
					signal: AbortSignal.timeout(10_000)
				}) as Promise<GrainThread>,
			profiles: async (actors) =>
				(await get('app.bsky.actor.getProfiles', { actors }, { current: pds.current })).profiles,
			self: () => session.profile,
			summaryMs: 120_000,
			threadMs: 30_000,
			localCommentMs: 120_000
		});
	}
	get active() {
		return this.#current();
	}
	get #view() {
		void this.#revision;
		return this.#actions;
	}
	get favorite() {
		return this.#view.favorite;
	}
	get likes() {
		return this.#view.likes;
	}
	get count() {
		return this.#view.count;
	}
	get ready() {
		return this.#view.ready;
	}
	get summaryFailed() {
		return this.#view.summaryFailed;
	}
	get liking() {
		return this.#view.liking;
	}
	get loading() {
		return this.#view.loading;
	}
	get posting() {
		return this.#view.posting;
	}
	get cursor() {
		return this.#view.cursor;
	}
	get loaded() {
		return this.#view.loaded;
	}
	get refreshFailed() {
		return this.#view.refreshFailed;
	}
	get rows() {
		return this.#view.visibleComments(visibleComment);
	}

	// Keep optimistic state across virtualized row remounts, but not every thread forever.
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

	async load() {
		if (!requestAccount()) await waitForAuth();
		if (this.active) await this.#actions.load();
	}
	async setFavorite(wanted: boolean) {
		try {
			if (!requestAccount()) await waitForAuth();
			if (this.active) await this.#actions.setFavorite(wanted);
		} catch (e) {
			if (this.active) return message(e, 'Couldn’t update your like. Try again.');
		}
	}
	async comments(more = false) {
		if (!requestAccount()) await waitForAuth();
		if (!this.active || this.loading || this.posting) return;
		this.error = '';
		try {
			await this.#actions.comments(more);
		} catch (e) {
			if (this.active) this.error = message(e, 'Couldn’t load comments.');
		}
	}
	async comment(text: string) {
		if (!this.active || this.loading || this.posting) return false;
		this.error = '';
		try {
			return await this.#actions.comment(text);
		} catch (e) {
			if (this.active) this.error = message(e, 'Couldn’t post your comment. Try again.');
			return false;
		}
	}
}
