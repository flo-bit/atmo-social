import type { ActorSearch } from '@atmo-dev/kit';

const AVATAR =
	/^https:\/\/cdn\.bsky\.app\/img\/(avatar(?:_thumbnail)?)\/plain\/(did:[a-z0-9]+:[a-zA-Z0-9._:-]+\/[a-z0-9]+)(?:@(jpeg|png|webp))?$/;

/** Request an alpha-capable rendition only for plain, unsigned Bluesky avatar URLs. */
export function avatarSrc<T extends string | undefined>(src: T, thumbnail = false): T {
	const match = src && AVATAR.exec(src);
	if (!match) return src;
	const [, preset, blob, format] = match;
	const size = thumbnail ? 'avatar_thumbnail' : preset;
	return `https://cdn.bsky.app/img/${size}/plain/${blob}@${format === 'png' ? 'png' : 'webp'}` as T;
}

/** The 128 px thumbnail for avatars drawn small. */
export const avatarThumb = <T extends string | undefined>(src: T): T => avatarSrc(src, true);

/** An account search whose suggestions carry thumbnail avatars. */
export const thumbSearch =
	(search: ActorSearch): ActorSearch =>
	async (query, signal) =>
		(await search(query, signal)).map((a) => ({ ...a, avatar: avatarThumb(a.avatar) }));
