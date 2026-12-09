import type { AppBskyActorDefs } from '@atcute/bluesky';
import { SvelteMap } from 'svelte/reactivity';
import type { Channel } from '@atmo-dev/kit/streamplace';
import { rememberAccount } from '#lib/apps/tiles/accounts.svelte.js';
import { ApiError } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';
import { authorsOf, current } from './api.js';
import { listed, streamVerdict } from './moderation.js';

type Profile = AppBskyActorDefs.ProfileViewDetailed;

/** How long new senders are gathered before they are looked up together. */
const WINDOW = 300;
/** The pause after a failed lookup, doubled for each failure in a row, up to `MAX_PAUSE`. */
const PAUSE = 5_000;
const MAX_PAUSE = 60_000;

/**
 * Keeps messages from accounts the viewer blocked or muted, and from accounts whose labels
 * hide them, out of a channel's chat. Only on this screen: `banLocally` writes nothing.
 * Returns a function to call whenever new authors may have arrived, and the senders checked so
 * far, which a mini-app card in a message goes by.
 */
export function moderateChat(channel: Channel, lookup = authorsOf) {
	/**
	 * Every sender checked so far: their profile as the app view has it for the viewer, or null
	 * when it could not be had (asked again after a pause, and null meanwhile). A sender
	 * not in it has not been checked yet: nothing is known of them, they are not cleared.
	 */
	const senders = new SvelteMap<string, Profile | null>();
	const asked = new Set<string>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	// One check at a time; authors that arrive meanwhile wait for the next.
	let checking = false;
	let stopped = false;
	// After a failure, nothing is asked before this (the app view's Retry-After, else a pause
	// that grows with each failure in a row).
	let pausedUntil = 0;
	let failures = 0;
	function schedule(delay = WINDOW) {
		if (stopped || timer) return;
		timer = setTimeout(check, Math.max(delay, pausedUntil - Date.now()));
	}
	async function check() {
		timer = undefined;
		if (checking || stopped) return;
		const dids = [...channel.authors.keys()].filter(
			(did) => !asked.has(did) && did !== session.did
		);
		if (!dids.length) return;
		for (const did of dids) asked.add(did);
		checking = true;
		try {
			const found = await lookup(dids);
			if (stopped) return;
			failures = 0;
			for (const did of dids) {
				const profile = found.get(did);
				// An account the app view does not have is one nothing can be shown of.
				senders.set(did, profile ?? null);
				if (!profile) continue;
				rememberAccount(profile);
				if (!listed(streamVerdict(current(profile), session.moderation))) channel.banLocally(did);
			}
		} catch (error) {
			if (stopped) return;
			failures++;
			const wait =
				error instanceof ApiError && error.retryAfter
					? error.retryAfter
					: Math.min(PAUSE * 2 ** (failures - 1), MAX_PAUSE);
			pausedUntil = Date.now() + wait;
			// Asked again after the pause.
			for (const did of dids) {
				asked.delete(did);
				if (!senders.has(did)) senders.set(did, null);
			}
		} finally {
			checking = false;
		}
		// Authors that came while this one was out, or those to ask again.
		if (
			!stopped &&
			[...channel.authors.keys()].some((did) => !asked.has(did) && did !== session.did)
		)
			schedule();
	}
	return {
		senders: senders as ReadonlyMap<string, Profile | null>,
		/**
		 * Whether a sender's messages may be shown outside the chat (over the corner player):
		 * `undefined` while not checked, or while a failed lookup waits to be asked again. Reads
		 * the viewer's blocks and mutes as they are now, so it is reactive.
		 */
		allows(did: string): boolean | undefined {
			const profile = senders.get(did);
			if (!profile) return undefined;
			return listed(streamVerdict(current(profile), session.moderation));
		},
		/** New authors are looked up together, a moment after they arrive. */
		update() {
			schedule();
		},
		stop() {
			stopped = true;
			clearTimeout(timer);
			timer = undefined;
		}
	};
}
