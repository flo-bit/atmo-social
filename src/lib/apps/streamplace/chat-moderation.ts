import type { Channel } from '@atmo-dev/kit/streamplace';
import { session } from '#lib/state/session.svelte.js';
import { authorsOf, current } from './api.js';
import { listed, streamVerdict } from './moderation.js';

/**
 * Keeps messages from accounts the viewer blocked or muted, and from accounts whose labels
 * hide them, out of a channel's chat. Only on this screen: `banLocally` writes nothing.
 * Returns a function to call whenever new authors may have arrived.
 */
export function moderateChat(channel: Channel, lookup = authorsOf) {
	const checked = new Set<string>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	async function check() {
		timer = undefined;
		const dids = [...channel.authors.keys()].filter(
			(did) => !checked.has(did) && did !== session.did
		);
		if (!dids.length) return;
		for (const did of dids) checked.add(did);
		try {
			const found = await lookup(dids);
			for (const [did, profile] of found)
				if (!listed(streamVerdict(current(profile), session.moderation))) channel.banLocally(did);
		} catch {
			// Asked again with the next authors.
			for (const did of dids) checked.delete(did);
		}
	}
	return {
		/** New authors are looked up together, a moment after they arrive. */
		update() {
			timer ??= setTimeout(check, 300);
		},
		stop() {
			clearTimeout(timer);
		}
	};
}
