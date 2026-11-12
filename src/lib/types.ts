import type { AppBskyActorDefs, AppBskyFeedDefs } from '@atcute/bluesky';

/** Fields shared by every profile view, so components accept any of them. */
export type Profile = {
	did: string;
	handle: string;
	displayName?: string;
	avatar?: string;
	description?: string;
	viewer?: AppBskyActorDefs.ViewerState;
	followersCount?: number;
};
export type PostView = AppBskyFeedDefs.PostView;
