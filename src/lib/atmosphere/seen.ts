import { forget, persist, persisted } from '#lib/state/persist.js';
import { session } from '#lib/state/session.svelte.js';

/**
 * Atmosphere items the reader has seen in For You, kept on this device for each account so
 * a fresh first page brings new ones. For You itself does not know what was seen: its older
 * items sink rather than go. Kept with the account's other cached data, so a sign-out or a
 * reset clears it too.
 */
export const SEEN_KEY = 'atmosphere:seen';
export const SEEN_LIMIT = 400;
export const SEEN_MAX_AGE = 7 * 24 * 3600_000;

let account: string | null | undefined;
let seen = new Map<string, number>();

/** The list of the account signed in now, read from its cache the first time it is asked for. */
function list(): Map<string, number> {
	if (account !== session.did) {
		account = session.did;
		const saved = account ? persisted(SEEN_KEY)?.data : undefined;
		seen = new Map(Array.isArray(saved) ? saved.filter(valid) : []);
		prune();
	}
	return seen;
}

const valid = (entry: unknown): entry is [string, number] =>
	Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'number';

function prune(now = Date.now()) {
	for (const [uri, at] of seen) if (now - at > SEEN_MAX_AGE) seen.delete(uri);
	// Oldest first, as they were added.
	for (const uri of seen.keys()) {
		if (seen.size <= SEEN_LIMIT) break;
		seen.delete(uri);
	}
}

export const isSeen = (uri: string) => list().has(uri);

/** Note an item as seen; a no-op when signed out. */
export function markSeen(uri: string, now = Date.now()) {
	const current = list();
	if (!account || current.has(uri)) return;
	current.set(uri, now);
	prune(now);
	persist(SEEN_KEY, [...current]);
}

/** For tests, and for a reset that does not reload. */
export function clearSeen() {
	seen = new Map();
	if (account) forget(SEEN_KEY);
	account = undefined;
}

/** How long a row has to be mostly on screen before it counts as seen. */
export const SEEN_AFTER = 1000;
const MOSTLY = 0.6;

let observer: IntersectionObserver | undefined;
const watched = new WeakMap<Element, { uri: string; timer?: ReturnType<typeof setTimeout> }>();

/**
 * Attachment for an Atmosphere row: once it has been mostly on screen for `SEEN_AFTER`,
 * the item counts as seen. A row taller than the screen counts when it fills most of it.
 */
export function whenSeen(uri: string) {
	return (node: Element) => {
		if (typeof IntersectionObserver === 'undefined') return;
		observer ??= new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					const state = watched.get(entry.target);
					if (!state) continue;
					const screen = entry.rootBounds?.height ?? innerHeight;
					const mostly =
						entry.isIntersecting &&
						(entry.intersectionRatio >= MOSTLY || entry.intersectionRect.height >= screen * MOSTLY);
					if (!mostly) {
						clearTimeout(state.timer);
						state.timer = undefined;
						continue;
					}
					state.timer ??= setTimeout(() => {
						observer!.unobserve(entry.target);
						markSeen(state.uri);
					}, SEEN_AFTER);
				}
			},
			{ threshold: Array.from({ length: 11 }, (_, i) => i / 10) }
		);
		watched.set(node, { uri });
		observer.observe(node);
		return () => {
			clearTimeout(watched.get(node)?.timer);
			watched.delete(node);
			observer!.unobserve(node);
		};
	};
}
