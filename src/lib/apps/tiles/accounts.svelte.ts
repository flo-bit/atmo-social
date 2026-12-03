import type { AppBskyActorDefs } from '@atcute/bluesky';
import { SvelteMap } from 'svelte/reactivity';
import type { TileVerdict as CardVerdict } from '@atmo-dev/kit/tiles';
import { session } from '#lib/state/session.svelte.js';
import { currentAuthor } from '#lib/state/shadow.svelte.js';
import { lookUp } from './authors.js';
import { tileVerdict } from './verdict.js';

type Profile = AppBskyActorDefs.ProfileViewDetailed;

/**
 * The accounts a mini-app card depends on, as the app view answers for this reader: the
 * mini-app's author, and whoever wrote the link (a chat message's sender, a video's author).
 * Read from inside Kit's card, which asks its verdict in a `$derived`: a read only queues the
 * lookup, and the answer is written later, so nothing is written while the card is worked out.
 *
 * Undefined while an account is looked up; null when the lookup failed, which shows nothing of
 * the mini-app. A failed one is asked again on a later read, a while after, and keeps counting
 * as failed meanwhile: an answer once given never turns back into "not known".
 */
const known = new SvelteMap<string, Profile | null>();
const asking = new Set<string>();
const failed = new Map<string, number>();
/** How long a failed lookup stands before a card that reads it asks again. */
export const RETRY_AFTER = 30_000;

const keyOf = (did: string) => `${session.did ?? ''} ${did}`;

function ask(key: string, did: string) {
	if (asking.has(key)) return;
	asking.add(key);
	// Outside the computation that read it.
	queueMicrotask(() => {
		if (known.size > 1000) known.clear();
		return lookUp(did)
			.then(
				(profile) => known.set(key, profile),
				() => {
					failed.set(key, Date.now());
					known.set(key, null);
				}
			)
			.finally(() => asking.delete(key));
	});
}

/** An account as the app view has it for this reader; undefined while it is looked up. */
export function accountOf(did: string): Profile | null | undefined {
	const key = keyOf(did);
	const hit = known.get(key);
	if (hit === undefined || (hit === null && Date.now() - (failed.get(key) ?? 0) > RETRY_AFTER))
		ask(key, did);
	return hit;
}

/** An account the app has read anyway (a chat sender), so that a card does not ask again. */
export function rememberAccount(profile: Profile) {
	const key = keyOf(profile.did);
	if (known.get(key) !== profile) known.set(key, profile);
}

/** What an account's moderation does to a mini-app card it is part of. */
export type Standing = { hidden: true; warning?: undefined } | { hidden?: false; warning?: string };
const CLEAR: Standing = {};
const HIDDEN: Standing = { hidden: true };

/**
 * What an account's moderation does to a card: nothing; a warning to click through; or nothing
 * of the mini-app at all (blocked either way, muted, labels that hide, a lookup that failed).
 * Undefined while it is not known, which includes the reader's own label preferences.
 */
export function standing(profile: Profile | null | undefined): Standing | undefined {
	if (profile === undefined || !session.prefsReady) return undefined;
	if (profile === null) return HIDDEN;
	const verdict = tileVerdict(currentAuthor(profile), session.moderation);
	if (!verdict.playable) return HIDDEN;
	return verdict.warning ? { warning: verdict.warning } : CLEAR;
}

/**
 * The card's verdict from the writer of the link and the mini-app's author: the link as written
 * as soon as either says so; otherwise nothing of the mini-app before both are known; covered
 * under either's warning, the writer's first.
 */
export function cardVerdict(
	writer: Standing | undefined,
	author: Standing | undefined
): CardVerdict {
	if (writer?.hidden || author?.hidden) return { hidden: true };
	if (!writer || !author) return { pending: true };
	const warning = writer.warning ?? author.warning;
	return warning ? { warning } : {};
}
