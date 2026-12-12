import type { ActorSearch } from '@atmo-dev/kit';
import { blueskyAvatarUrl } from '@atmo-dev/kit/social';

export const avatarSrc = <T extends string | undefined>(src: T, thumbnail = false): T =>
	(src && blueskyAvatarUrl(src, thumbnail)) as T;

/** The 128 px thumbnail for avatars drawn small. */
export const avatarThumb = <T extends string | undefined>(src: T): T => avatarSrc(src, true);

/** An account search whose suggestions carry thumbnail avatars. */
export const thumbSearch =
	(search: ActorSearch): ActorSearch =>
	async (query, signal) =>
		(await search(query, signal)).map((a) => ({ ...a, avatar: avatarThumb(a.avatar) }));
