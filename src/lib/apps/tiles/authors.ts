import type { AppBskyActorDefs } from '@atcute/bluesky';
import { get } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';

type Profile = AppBskyActorDefs.ProfileViewDetailed;

/**
 * Accounts asked for at about the same time, as the icons of a library or the cards of a chat
 * come near together: one `getProfiles` for every 25 of them rather than a request each. An
 * account the app view does not return is a failed lookup, as `getProfile` would have answered.
 */
type Waiting = { resolve: (profile: Profile) => void; reject: (error: unknown) => void };
let batch: { account: string | null; asked: Map<string, Waiting[]> } | null = null;

/** An account as the app view answers for the signed-in reader, asked together with others. */
export function lookUp(did: string): Promise<Profile> {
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
