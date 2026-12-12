import type { AppBskyActorDefs } from '@atcute/bluesky';
import { ApiError, get } from '#lib/api.js';
import { session } from '#lib/state/session.svelte.js';
import { profileState } from '#lib/state/shadow.svelte.js';
import type { Author } from './moderation.js';

// A post's author as the app view has them for this reader: labels, blocks and mutes.

type Detailed = AppBskyActorDefs.ProfileViewDetailed;

/** `null` when the app view has no such account to show (taken down, deactivated). */
export async function loadAuthor(actor: string): Promise<Detailed | null> {
	try {
		return await get('app.bsky.actor.getProfile', { actor });
	} catch (error) {
		if (error instanceof ApiError && (error.status === 400 || error.status === 404)) return null;
		throw error;
	}
}

/** For `query`: one answer per reader and account, shared by cards and the reader. */
export const authorQuery = (actor: string) =>
	[`blog-author:${session.did ?? ''}:${actor}`, () => loadAuthor(actor)] as const;

/** A block or mute made in this session counts at once, before the profile is read again. */
export function current(profile: Detailed): Detailed {
	const now = profileState(profile);
	return {
		...profile,
		viewer: {
			...profile.viewer,
			blocking: (now.blocking ?? undefined) as any,
			blockedBy: now.blockedBy,
			muted: now.muted
		}
	};
}

/** What a lookup says so far. A failed one is `false`, never a pass. */
export const authorOf = (lookup: {
	data: Detailed | null | undefined;
	error: string | null;
}): Author =>
	lookup.data !== undefined
		? lookup.data && current(lookup.data)
		: lookup.error
			? false
			: undefined;

/** Authors by DID, 25 a request. Throws when the app view cannot be asked: nothing is assumed. */
export async function loadAuthors(
	dids: string[],
	active?: () => boolean
): Promise<Map<string, Detailed>> {
	const unique = [...new Set(dids)];
	const found = new Map<string, Detailed>();
	for (let index = 0; index < unique.length; index += 25) {
		// Check each batch here and again at dispatch after auth restoration.
		if (active && !active()) throw new DOMException('Moderation changed', 'AbortError');
		const { profiles } = await get(
			'app.bsky.actor.getProfiles',
			{
				actors: unique.slice(index, index + 25) as any
			},
			{ current: active }
		);
		for (const profile of profiles) found.set(profile.did, current(profile));
	}
	return found;
}
