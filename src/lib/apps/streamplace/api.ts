import type { AppBskyActorDefs } from '@atcute/bluesky';
import {
	getLiveStreams,
	getLiveStreamsCached,
	getLivestream,
	getVideos,
	type LivestreamView,
	type RecordWriter,
	type VideoView,
	type Viewer
} from '@atmo-dev/kit/streamplace-data';
import { createRecord, deleteRecord } from '#lib/actions.js';
import { get } from '#lib/api.js';
import { avatarThumb } from '#lib/util/avatar.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import { session } from '#lib/state/session.svelte.js';
import { profileState } from '#lib/state/shadow.svelte.js';
import {
	kept,
	listed,
	nodeError,
	nodeSignal,
	streamVerdict,
	withTimeout,
	type StreamVerdict
} from './moderation.js';

type Detailed = AppBskyActorDefs.ProfileViewDetailed;
/** A stream or video with its author as the app view gives them: names, labels, viewer state. */
export type Moderated<T> = T & { verdict: StreamVerdict };

/** Authors from the app's own client, so labels and the viewer's blocks and mutes come along. */
export async function authorsOf(dids: string[]): Promise<Map<string, Detailed>> {
	const unique = [...new Set(dids)];
	const found = new Map<string, Detailed>();
	for (let i = 0; i < unique.length; i += 25) {
		const { profiles } = await get('app.bsky.actor.getProfiles', {
			actors: unique.slice(i, i + 25) as any
		});
		for (const profile of profiles) found.set(profile.did, profile);
	}
	return found;
}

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

/**
 * Fills in each item's author and leaves out those the viewer should not see in a list.
 * Accounts the app view does not know are kept, as the node named them.
 */
export async function moderate<T extends { author: { did: string } }>(
	items: T[],
	/** On the account's own profile, which has its own gate: covered, never left out. */
	keep = false
): Promise<Moderated<T>[]> {
	const authors = await authorsOf(items.map((item) => item.author.did));
	return items.flatMap((item) => {
		const profile = authors.get(item.author.did);
		const found = streamVerdict(profile && current(profile), session.moderation);
		if (!keep && !listed(found)) return [];
		// Kept, but covered: a hidden or muted account's own videos show no pictures.
		const verdict = keep ? kept(found) : found;
		const author = profile
			? {
					...item.author,
					did: profile.did,
					handle: profile.handle,
					displayName: profile.displayName,
					avatar: avatarThumb(profile.avatar)
				}
			: item.author;
		return [{ ...item, author, verdict }];
	});
}

/** Everyone live now, most watched first, with names filled in and moderation applied. */
export async function liveNow(): Promise<Moderated<LivestreamView>[]> {
	return moderate(await getLiveStreams({ signal: nodeSignal() }));
}

/** Whether an account is live now. Shares the live list with other callers for half a minute. */
export async function isLive(did: string): Promise<LivestreamView | undefined> {
	const streams = await withTimeout(getLiveStreamsCached());
	return streams.find((stream) => stream.author.did === did);
}

/**
 * A channel's latest stream and whether it is live now. Neither read holds the page up for
 * long: without an answer the socket decides.
 */
export async function channelState(did: string) {
	const [stream, live] = await Promise.all([
		getLivestream(did, { signal: nodeSignal() }).catch(() => null),
		isLive(did).catch(() => undefined)
	]);
	return { stream: live ?? stream, live: !!live, at: Date.now() };
}

/** Recent videos, everyone's or one account's. */
export const videoList = (repo?: string) =>
	pager(
		`streamplace-videos:${session.did ?? ''}:${repo ?? ''}`,
		() =>
			new Pager<Moderated<VideoView>>(
				async (cursor) => {
					const { videos, cursor: next } = await getVideos(
						{ repo, limit: 24, cursor },
						{ signal: nodeSignal() }
					).catch((e) => {
						throw new Error(nodeError(e));
					});
					// One account's own videos are shown on their profile, which has its own gate.
					const items = await moderate(videos, !!repo);
					// The node returns the last cursor again at the end.
					return { items, cursor: videos.length && next !== cursor ? next : undefined };
				},
				(video) => video.uri
			)
	);

/** What the chat writes: chat messages, and the streamer's own tools (Kit asks before a ban). */
const WRITABLE = /^place\.stream\.chat\.[a-zA-Z]+$|^app\.bsky\.graph\.block$/;

/**
 * Chat messages go to the signed-in account's repository with the app's own client.
 * `transition:generic`, which the app asks for at sign-in, covers them.
 */
export const chatWriter: RecordWriter = {
	async create(collection, record) {
		if (!session.did) throw new Error('Sign in to continue');
		if (!WRITABLE.test(collection)) throw new Error('Not allowed');
		const { uri, cid } = await createRecord(collection, record as Record<string, unknown>);
		return { uri, cid };
	},
	async delete(uri) {
		if (!session.did) throw new Error('Sign in to continue');
		await deleteRecord(uri);
	}
};
export const chatWritable = (collection: string) => WRITABLE.test(collection);

/** The signed-in account as the chat shows it. */
export function chatViewer(): Viewer | null {
	const profile = session.profile;
	if (!session.did || !profile || profile.did !== session.did) return null;
	return {
		did: profile.did,
		handle: profile.handle,
		displayName: profile.displayName,
		avatar: avatarThumb(profile.avatar)
	};
}
