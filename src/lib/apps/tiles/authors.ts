import type { AppBskyActorDefs } from '@atcute/bluesky';
import { ApiError, get } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';

type Profile = AppBskyActorDefs.ProfileViewDetailed;

/**
 * Accounts asked for at about the same time, as the icons of a library or the cards of a busy
 * chat come in: one `getProfiles` for every 25 of them rather than a request each, gathered over
 * `WINDOW`, at most `PARALLEL` requests at once. An account the app view does not return is a
 * failed lookup, as `getProfile` would have answered. A library's icons come near together and
 * ask with no window (`wait` 0): they are all there at once.
 *
 * When the app view says to slow down (429) or fails, nothing more is asked of it for a while
 * (its `Retry-After`, else `PAUSE`): lookups meanwhile fail at once, and a failed lookup shows
 * nothing of a mini-app, so this fails closed.
 */
export const WINDOW = 200;
export const PARALLEL = 2;
export const PAUSE = 10_000;

type Waiting = { resolve: (profile: Profile) => void; reject: (error: unknown) => void };
type Batch = { account: string | null; asked: Map<string, Waiting[]> };
let batch: Batch | null = null;
let pausedUntil = 0;
let running = 0;
const queue: (() => void)[] = [];

/** An account as the app view answers for the signed-in reader, asked together with others. */
export function lookUp(did: string, wait = WINDOW): Promise<Profile> {
	if (Date.now() < pausedUntil) return Promise.reject(new Error('The app view asked for a pause.'));
	// A batch gathered for another account is sent as it is (and answered as failed); this one
	// starts a batch of its own.
	if (!batch || batch.account !== session.did) {
		const next: Batch = (batch = { account: session.did, asked: new Map() });
		setTimeout(() => {
			if (batch === next) batch = null;
			void askFor(next);
		}, wait);
	}
	const { asked } = batch;
	return new Promise((resolve, reject) =>
		asked.set(did, [...(asked.get(did) ?? []), { resolve, reject }])
	);
}

/** Runs `task` when fewer than `PARALLEL` others are running. */
async function inTurn<T>(task: () => Promise<T>): Promise<T> {
	if (running >= PARALLEL) await new Promise<void>((go) => queue.push(go));
	running++;
	try {
		return await task();
	} finally {
		running--;
		queue.shift()?.();
	}
}

async function askFor({ account, asked }: Batch) {
	const all = [...asked];
	const parts = Array.from({ length: Math.ceil(all.length / 25) }, (_, index) =>
		all.slice(index * 25, index * 25 + 25)
	);
	await Promise.all(
		parts.map((part) => {
			const settle = (found: Map<string, Profile> | null, error?: unknown) => {
				for (const [did, waiting] of part)
					for (const one of waiting) {
						const profile = found?.get(did);
						if (profile) one.resolve(profile);
						else one.reject(error ?? new Error('The author’s account is unavailable.'));
					}
			};
			return inTurn(async () => {
				// Answered for the reader who asked, or not at all.
				if (session.did !== account) return settle(null, new Error('Signed in as someone else'));
				if (Date.now() < pausedUntil)
					return settle(null, new Error('The app view asked for a pause.'));
				try {
					const { profiles } = await get('app.bsky.actor.getProfiles', {
						actors: part.map(([did]) => did as `did:${string}:${string}`)
					});
					settle(new Map(profiles.map((profile) => [profile.did, profile])));
				} catch (error) {
					const wait = error instanceof ApiError && error.retryAfter ? error.retryAfter : PAUSE;
					pausedUntil = Math.max(pausedUntil, Date.now() + wait);
					settle(null, error);
				}
			});
		})
	);
}

/** For tests: forget any pause and batch. */
export function resetLookUps() {
	batch = null;
	pausedUntil = 0;
}
