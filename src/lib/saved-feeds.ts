import * as TID from '@atcute/tid';
import { errorMessage } from './api.js';
import { setPref, type RawPref, type SavedFeed } from './state/prefs.js';
import { session } from './state/session.svelte.js';
import { toast } from './state/toast.svelte.js';

const current = (raw: RawPref[]): SavedFeed[] => {
	const items = raw.find((p) => p.$type === 'app.bsky.actor.defs#savedFeedsPrefV2')?.items;
	// First change for an account without saved feeds starts from the visible defaults.
	return items?.length ? [...items] : [...session.prefs.savedFeeds];
};

async function change(fn: (items: SavedFeed[]) => SavedFeed[]) {
	if (!session.require()) return;
	try {
		await session.updatePrefs((raw) =>
			setPref(raw, 'savedFeedsPrefV2', { items: fn(current(raw)) })
		);
	} catch (e) {
		toast(errorMessage(e));
	}
}

export const savedFeed = (value: string) => session.prefs.savedFeeds.find((f) => f.value === value);

export function saveFeed(value: string, type: 'feed' | 'list', pinned: boolean) {
	return change((items) =>
		items.some((f) => f.value === value)
			? items.map((f) => (f.value === value ? { ...f, pinned } : f))
			: [...items, { id: TID.now(), type, value, pinned }]
	);
}
export function removeFeed(value: string) {
	return change((items) => items.filter((f) => f.value !== value));
}
export function setPinned(value: string, pinned: boolean) {
	return change((items) => items.map((f) => (f.value === value ? { ...f, pinned } : f)));
}
/** Move within the pinned feeds, which determines the order of the home tabs. */
export function movePinned(value: string, delta: -1 | 1) {
	return change((items) => {
		const pinned = items.filter((f) => f.pinned);
		const index = pinned.findIndex((f) => f.value === value);
		const target = index + delta;
		if (index < 0 || target < 0 || target >= pinned.length) return items;
		[pinned[index], pinned[target]] = [pinned[target], pinned[index]];
		return [...pinned, ...items.filter((f) => !f.pinned)];
	});
}
