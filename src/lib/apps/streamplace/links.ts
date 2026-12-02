import { parseStreamplaceLink } from '@atmo-dev/kit';

/** A stream.place link: a channel, or one of its videos when `rkey` is set. */
export type StreamplaceRef = { actor: string; rkey?: string };

export const VIDEO = 'place.stream.video';
export const LIVESTREAM = 'place.stream.livestream';

/**
 * `https://stream.place/{handle or DID}` and `https://stream.place/{handle or DID}/video/{rkey}`.
 * Syntax only: no network.
 */
export function matchStreamplace(url: URL): StreamplaceRef | null {
	if (url.hostname !== 'stream.place' && url.hostname !== 'www.stream.place') return null;
	if (url.username || url.password || url.port) return null;
	const video = /^\/([^/]+)\/video\/([A-Za-z0-9._~:-]{1,512})\/?$/.exec(url.pathname);
	if (video) {
		const channel = parseStreamplaceLink(`https://stream.place/${video[1]}`);
		return channel ? { actor: channel.actor, rkey: video[2] } : null;
	}
	const channel = parseStreamplaceLink(`https://stream.place${url.pathname}`);
	return channel ? { actor: channel.actor } : null;
}

const segment = (actor: string) => encodeURIComponent(actor);
/** A channel's page in this app. */
export const channelHref = (actor: string) => `/profile/${segment(actor)}/live`;
/** A video's page in this app. */
export const videoHref = (actor: string, rkey: string) =>
	`/profile/${segment(actor)}/video/${encodeURIComponent(rkey)}`;
export const videoUri = (did: string, rkey: string) => `at://${did}/${VIDEO}/${rkey}`;
