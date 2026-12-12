import { get } from '#lib/api.js';
import { query } from '#lib/state/query.svelte.js';
import { session } from '#lib/state/session.svelte.js';
import { current, loadAuthor } from '../blog/author.js';
import { mayName } from './moderation.js';

// Never authorize from a stale-while-revalidate cache. Each view (and each
// profile tab) needs its own successful read under the current subscriptions.
export const tangledAuthor = (actor: string) =>
	query(null, async () => {
		const profile = await loadAuthor(actor);
		if (actor.startsWith('did:')) return profile?.did === actor ? profile : null;
		return profile?.handle.toLowerCase() === actor.toLowerCase() ? profile : null;
	});

/** Kit 0.46 uses public getProfiles as an allow-list, excluding *any* third-party
 * label. Supply that one lookup through Social's viewer-aware AppView instead.
 * Return only approved identities, never a placeholder for a missing actor.
 * A new fetch per read also scopes Kit's fetch-keyed cache to that read. */
export function tangledReader(read = globalThis.fetch) {
	const context = session.moderationContext;
	const active = () => !!context && context === session.moderationContext;
	const fetch: typeof globalThis.fetch = async (input, init) => {
		if (!active()) throw new DOMException('Moderation changed', 'AbortError');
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
				current: active
			}
		);
		if (!active()) throw new DOMException('Moderation changed', 'AbortError');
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
	// Follow-up owner lookups must use the same guard, even after a slow body read.
	return { fetch, active };
}

export const tangledFetch = (read?: typeof fetch) => tangledReader(read).fetch;
