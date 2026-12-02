import {
	getLiveStreams,
	getLiveStreamsCached,
	getVideos,
	withProfiles,
	type LivestreamView,
	type RecordWriter,
	type VideoView,
	type Viewer
} from '@atmo-dev/kit/streamplace-data';
import { createRecord, deleteRecord } from '#lib/actions.js';
import { Pager, pager } from '#lib/state/pager.svelte.js';
import { session } from '#lib/state/session.svelte.js';

/** Everyone live now, most watched first, with names and avatars filled in. */
export async function liveNow(signal?: AbortSignal): Promise<LivestreamView[]> {
	return withProfiles(await getLiveStreams({ signal }), { signal });
}

/** Whether an account is live now. Shares the live list with other callers for half a minute. */
export async function isLive(did: string): Promise<LivestreamView | undefined> {
	const streams = await getLiveStreamsCached();
	return streams.find((stream) => stream.author.did === did);
}

/** Recent videos, everyone's or one account's. */
export const videoList = (repo?: string) =>
	pager(
		`streamplace-videos:${repo ?? ''}`,
		() =>
			new Pager<VideoView>(
				async (cursor) => {
					const { videos, cursor: next } = await getVideos({ repo, limit: 24, cursor });
					// The node often leaves names and avatars out.
					const items = repo ? videos : await withProfiles(videos);
					// The node returns the last cursor again at the end.
					return { items, cursor: videos.length && next !== cursor ? next : undefined };
				},
				(video) => video.uri
			)
	);

/**
 * Chat messages go to the signed-in account's repository with the app's own client.
 * `transition:generic`, which the app asks for at sign-in, covers them.
 */
export const chatWriter: RecordWriter = {
	async create(collection, record) {
		if (!session.did) throw new Error('Sign in to continue');
		const { uri, cid } = await createRecord(collection, record as Record<string, unknown>);
		return { uri, cid };
	},
	async delete(uri) {
		if (!session.did) throw new Error('Sign in to continue');
		await deleteRecord(uri);
	}
};

/** The signed-in account as the chat shows it. */
export function chatViewer(): Viewer | null {
	const profile = session.profile;
	if (!session.did || !profile || profile.did !== session.did) return null;
	return {
		did: profile.did,
		handle: profile.handle,
		displayName: profile.displayName,
		avatar: profile.avatar
	};
}
