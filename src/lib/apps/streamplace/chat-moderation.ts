import type { AppBskyActorDefs } from '@atcute/bluesky';
import { SvelteMap } from 'svelte/reactivity';
import type { Channel } from '@atmo-dev/kit/streamplace';
import { rememberAccount } from '#lib/apps/tiles/accounts.svelte.js';
import { session } from '#lib/state/session.svelte.js';
import { authorsOf, current } from './api.js';
import { listed, streamVerdict } from './moderation.js';

type Profile = AppBskyActorDefs.ProfileViewDetailed;

/**
 * Keeps messages from accounts the viewer blocked or muted, and from accounts whose labels
 * hide them, out of a channel's chat. Only on this screen: `banLocally` writes nothing.
 * Returns a function to call whenever new authors may have arrived, and the senders checked so
 * far, which a mini-app card in a message goes by.
 */
export function moderateChat(channel: Channel, lookup = authorsOf) {
	/**
	 * Every sender checked so far: their profile as the app view has it for the viewer, or null
	 * when it could not be had (asked again with the next authors, and null meanwhile). A sender
	 * not in it has not been checked yet: nothing is known of them, they are not cleared.
	 */
	const senders = new SvelteMap<string, Profile | null>();
	const asked = new Set<string>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	async function check() {
		timer = undefined;
		const dids = [...channel.authors.keys()].filter(
			(did) => !asked.has(did) && did !== session.did
		);
		if (!dids.length) return;
		for (const did of dids) asked.add(did);
		try {
			const found = await lookup(dids);
			for (const did of dids) {
				const profile = found.get(did);
				// An account the app view does not have is one nothing can be shown of.
				senders.set(did, profile ?? null);
				if (!profile) continue;
				rememberAccount(profile);
				if (!listed(streamVerdict(current(profile), session.moderation))) channel.banLocally(did);
			}
		} catch {
			// Asked again with the next authors.
			for (const did of dids) {
				asked.delete(did);
				if (!senders.has(did)) senders.set(did, null);
			}
		}
	}
	return {
		senders: senders as ReadonlyMap<string, Profile | null>,
		/** New authors are looked up together, a moment after they arrive. */
		update() {
			timer ??= setTimeout(check, 300);
		},
		stop() {
			clearTimeout(timer);
		}
	};
}
