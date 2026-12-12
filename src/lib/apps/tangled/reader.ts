import { get } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';
import { current, loadAuthor } from '../blog/author.js';
import { mayName } from './moderation.js';

// A profile or blog lookup started before preferences arrived may be missing
// subscribed labels. Ask after preferences are known, once per viewer and actor.
export const tangledAuthor = (actor: string) =>
	[
		`tangled-author:${session.did ?? ''}:${session.prefs.labelers.join(',')}:${actor}`,
		async () => {
			const profile = await loadAuthor(actor);
			if (actor.startsWith('did:')) return profile?.did === actor ? profile : null;
			return profile?.handle.toLowerCase() === actor.toLowerCase() ? profile : null;
		}
	] as const;

/** Kit 0.46 uses public getProfiles as an allow-list, excluding *any* third-party
 * label. Supply that one lookup through Social's viewer-aware AppView instead.
 * Return only approved identities, never a placeholder for a missing actor.
 * A new fetch per read also scopes Kit's fetch-keyed cache to that read. */
export function tangledFetch(read = globalThis.fetch): typeof fetch {
	const viewer = session.did;
	return async (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		if (
			url.origin !== 'https://public.api.bsky.app' ||
			url.pathname !== '/xrpc/app.bsky.actor.getProfiles'
		)
			return read(input, init);
		const actors = url.searchParams.getAll('actors');
		const { profiles } = await get(
			'app.bsky.actor.getProfiles',
			{ actors },
			{
				signal: init?.signal ?? undefined,
				current: () => session.prefsKnown && viewer === session.did
			}
		);
		return Response.json({
			profiles: profiles.flatMap((profile) => {
				const did = profile.did;
				return profile.handle &&
					actors.includes(did) &&
					mayName({ author: current(profile), did }, session.moderation)
					? [{ did }]
					: [];
			})
		});
	};
}
