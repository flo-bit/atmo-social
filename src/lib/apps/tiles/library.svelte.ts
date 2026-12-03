import type { AppBskyActorDefs } from '@atcute/bluesky';
import type { TilePointer } from '@atmo-dev/kit/tiles-data';
import { get, post } from '#lib/api.js';
import { query } from '#lib/state/query.svelte.js';
import { session } from '#lib/state/session.svelte.js';
import { profileState } from '#lib/state/shadow.svelte.js';
import { toast } from '#lib/state/toast.svelte.js';
import { tilePicture, tileVerdict, type TileVerdict } from './index.js';
import { TileInstalls } from './installs.svelte.js';
import { TILE_INSTALL_COLLECTION as collection, type Listed } from './installs.js';
import { tileHref, tileIconUrl, tileRecord, tileScreenshotUrl, type TileInfo } from './record.js';

type Profile = AppBskyActorDefs.ProfileViewDetailed;

/** The signed-in account's installed mini-apps: read from and written to its own server. */
export const installs = new TileInstalls({
	account: () => session.did,
	list: (repo, cursor) =>
		get('com.atproto.repo.listRecords', {
			repo,
			collection,
			limit: 100,
			cursor
		}) as Promise<Listed>,
	create: (repo, record, rkey) =>
		post('com.atproto.repo.createRecord', { repo, collection, rkey, record }),
	remove: async (repo, rkey) => {
		await post('com.atproto.repo.deleteRecord', { repo, collection, rkey });
	},
	// Read now, not from what a card read earlier: the record may have been published again.
	current: async (tile) => (await tileRecord(tile, true))?.cid ?? null,
	notify: toast
});

/**
 * Authors asked for at about the same time, as the icons of a library come near together:
 * one `getProfiles` for every 25 of them rather than a request each. An account the app view
 * does not return is a failed lookup, as `getProfile` would have answered, and stays covered.
 */
type Waiting = { resolve: (profile: Profile) => void; reject: (error: unknown) => void };
let batch: { account: string | null; asked: Map<string, Waiting[]> } | null = null;
function lookUp(did: string): Promise<Profile> {
	if (!batch) {
		const next = (batch = { account: session.did, asked: new Map() });
		setTimeout(() => {
			batch = null;
			void askFor(next);
		});
	}
	const { asked } = batch;
	return new Promise((resolve, reject) =>
		asked.set(did, [...(asked.get(did) ?? []), { resolve, reject }])
	);
}
async function askFor({ account, asked }: NonNullable<typeof batch>) {
	const all = [...asked];
	const parts = Array.from({ length: Math.ceil(all.length / 25) }, (_, index) =>
		all.slice(index * 25, index * 25 + 25)
	);
	await Promise.all(
		parts.map(async (part) => {
			const settle = (found: Map<string, Profile> | null, error?: unknown) => {
				for (const [did, waiting] of part)
					for (const one of waiting) {
						const profile = found?.get(did);
						if (profile) one.resolve(profile);
						else one.reject(error ?? new Error('The author’s account is unavailable.'));
					}
			};
			// Answered for the reader who asked, or not at all.
			if (session.did !== account) return settle(null, new Error('Signed in as someone else'));
			try {
				const { profiles } = await get('app.bsky.actor.getProfiles', {
					actors: part.map(([did]) => did as `did:${string}:${string}`)
				});
				settle(new Map(profiles.map((profile) => [profile.did, profile])));
			} catch (error) {
				settle(null, error);
			}
		})
	);
}

/** A mini-app's author as the app view answers for this reader: the lookup a tile card makes. */
export const authorQuery = (did: string) =>
	query(`tile-author:${session.did ?? ''}:${did}`, () => lookUp(did));

/** Whether an author's mini-app may run. A block or mute made in this session counts at once. */
export function authorVerdict(data: Profile | undefined): TileVerdict {
	if (!data) return tileVerdict(undefined, session.moderation);
	const now = profileState(data);
	const viewer = { ...data.viewer, blocking: now.blocking ?? undefined, muted: now.muted };
	return tileVerdict({ ...data, viewer }, session.moderation);
}

/**
 * What the library shows of one mini-app, away from any post. In this order, and nothing
 * before `active` says the reader is near it: the author, as the app view answers for this
 * reader; then, only if their mini-app may be shown, its record from the author's own server.
 * A blocked, muted, hidden or labelled author's server is never asked, nor one whose account
 * could not be looked up; and no picture is shown under a warning.
 *
 * Made while a component is set up: it holds an effect.
 */
export class TileView {
	#options: {
		pointer: () => TilePointer | null | undefined;
		active?: () => boolean;
		known?: () => Profile | undefined;
	};
	#known = $derived.by(() => {
		const known = this.#options.known?.();
		return known && known.did === this.#options.pointer()?.did ? known : undefined;
	});
	#lookup = $derived.by(() => {
		const did = this.#options.pointer()?.did;
		const active = this.#options.active?.() ?? true;
		return did && active && !this.#known ? authorQuery(did) : undefined;
	});
	#found = $state.raw<{ uri: string; info: TileInfo | null } | { uri: string; failed: true }>();
	#again = $state(0);

	constructor(options: {
		pointer: () => TilePointer | null | undefined;
		/** Whether the reader is near it; nothing is asked before. */
		active?: () => boolean;
		/** The author's profile where the page has it already, read as the viewer. */
		known?: () => Profile | undefined;
	}) {
		this.#options = options;
		$effect(() => {
			const tile = options.pointer();
			void this.#again;
			if (!tile || !this.verdict.playable) return;
			let alive = true;
			tileRecord(tile).then(
				(info) => alive && (this.#found = { uri: tile.uri, info }),
				() => alive && (this.#found = { uri: tile.uri, failed: true })
			);
			return () => (alive = false);
		});
	}

	get #pointer() {
		return this.#options.pointer();
	}
	get author(): Profile | undefined {
		return this.#known ?? this.#lookup?.data;
	}
	get verdict(): TileVerdict {
		return authorVerdict(this.author);
	}
	get #record() {
		const found = this.#found;
		return found && found.uri === this.#pointer?.uri && this.verdict.playable ? found : undefined;
	}
	/** The record's own words, once read. */
	get info(): TileInfo | undefined {
		const record = this.#record;
		return (record && 'info' in record && record.info) || undefined;
	}
	/** Still finding out: the author, or the record of one who may be shown. */
	get loading() {
		if (this.author) return this.verdict.playable && !this.#record;
		return !this.#lookup?.error;
	}
	/** Why it cannot be opened, in the app's words; undefined while it can, or is not known yet. */
	get unavailable(): string | undefined {
		if (this.loading) return undefined;
		if (!this.author) return 'The author’s account is unavailable.';
		if (!this.verdict.playable) return this.verdict.reason ?? 'Unavailable';
		const record = this.#record;
		if (record && 'failed' in record) return 'This mini-app could not be loaded.';
		return this.info ? undefined : 'This mini-app no longer exists.';
	}
	/** Whether asking again could help. */
	get failed() {
		const record = this.#record;
		return !!this.#lookup?.error || (!!record && 'failed' in record);
	}
	retry() {
		if (this.#lookup?.error) void this.#lookup.reload();
		this.#again++;
	}
	get #pictures() {
		// Under a warning there is no cover to click through here, so there is no picture; and
		// none before the reader's own label preferences are in.
		return session.prefsReady && !this.verdict.warning && tilePicture(this.verdict, true);
	}
	get icon() {
		const { info } = this;
		return this.#pictures && info?.icon ? tileIconUrl(this.#pointer!.did, info.icon) : undefined;
	}
	get screenshot() {
		const { info } = this;
		return this.#pictures && info?.screenshot
			? tileScreenshotUrl(this.#pointer!.did, info.screenshot)
			: undefined;
	}
	get href() {
		const tile = this.#pointer;
		return tile ? tileHref(tile, this.author?.handle) : undefined;
	}
}

/**
 * The mini-app the reader has just opened from their library: its page starts it, once. Any
 * other way of arriving there (a link, a reload, Back) shows its card with Play.
 *
 * The press is taken by the page it leads to as that page opens (`takeOpened`), and forgotten
 * when the library is left for anywhere else (`forgetOpened`): a press whose page never came
 * does not start the mini-app when it is reached some other way later.
 */
let opened: { uri: string; rkey: string; at: number } | undefined;
export function openTile(pointer: TilePointer) {
	opened = { uri: pointer.uri, rkey: pointer.rkey, at: Date.now() };
}
/** On opening the page of the mini-app with this key: the one opened from the library, if any. */
export function takeOpened(rkey: string): string | undefined {
	const uri = opened?.rkey === rkey && Date.now() - opened.at < 10_000 ? opened.uri : undefined;
	opened = undefined;
	return uri;
}
export function forgetOpened() {
	opened = undefined;
}
