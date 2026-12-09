import type { ActorSearch } from '@atmo-dev/kit';

const FULL = /^https:\/\/cdn\.bsky\.app\/img\/avatar\//;

/**
 * The 128 px thumbnail of a Bluesky CDN avatar, for avatars drawn small. The API returns the
 * 1000 px original; bsky.app shows thumbnails too. Any other URL is returned as is.
 */
export const avatarThumb = <T extends string | undefined>(src: T): T =>
	(src?.replace(FULL, 'https://cdn.bsky.app/img/avatar_thumbnail/') ?? src) as T;

/** An account search whose suggestions carry thumbnail avatars. */
export const thumbSearch =
	(search: ActorSearch): ActorSearch =>
	async (query, signal) =>
		(await search(query, signal)).map((a) => ({ ...a, avatar: avatarThumb(a.avatar) }));
