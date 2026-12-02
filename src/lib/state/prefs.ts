import {
	interpretMutedWordPreferences,
	LabelPreference,
	type ModerationPreferences
} from '@atcute/bluesky-moderation';
import type { AppBskyActorDefs } from '@atcute/bluesky';
import { BSKY_LABELER } from '../api.js';

export const DISCOVER = 'at://did:plc:z72i7hdynmk6r22z27h6tvur/app.bsky.feed.generator/whats-hot';

export type RawPref = { $type: string; [key: string]: any };
export type SavedFeed = {
	id: string;
	type: 'feed' | 'list' | 'timeline';
	value: string;
	pinned: boolean;
};
export type MutedWord = AppBskyActorDefs.MutedWord;
export type LabelVisibility = 'ignore' | 'show' | 'warn' | 'hide';
export type FeedViewPrefs = {
	hideReplies: boolean;
	hideRepliesByUnfollowed: boolean;
	hideReposts: boolean;
	hideQuotePosts: boolean;
};
export type ThreadSort = 'top' | 'oldest' | 'newest';

export type Prefs = {
	raw: RawPref[];
	savedFeeds: SavedFeed[];
	adultContentEnabled: boolean;
	labels: { label: string; labelerDid?: string; visibility: LabelVisibility }[];
	labelers: string[];
	mutedWords: MutedWord[];
	hiddenPosts: string[];
	feedView: FeedViewPrefs;
	threadSort: ThreadSort;
	moderation: ModerationPreferences;
};

const defaultFeeds = (): SavedFeed[] => [
	{ id: 'timeline', type: 'timeline', value: 'following', pinned: true },
	{ id: 'discover', type: 'feed', value: DISCOVER, pinned: true }
];

const find = (raw: RawPref[], type: string, match?: (p: RawPref) => boolean) =>
	raw.find((p) => p.$type === `app.bsky.actor.defs#${type}` && (!match || match(p)));

export function parsePrefs(raw: RawPref[]): Prefs {
	const saved = find(raw, 'savedFeedsPrefV2')?.items as SavedFeed[] | undefined;
	const feedView = find(raw, 'feedViewPref', (p) => p.feed === 'home');
	const sort = find(raw, 'threadViewPref')?.sort;
	const labels = raw
		.filter((p) => p.$type === 'app.bsky.actor.defs#contentLabelPref')
		.map((p) => ({ label: p.label, labelerDid: p.labelerDid, visibility: p.visibility }));
	const mutedWordsPref = find(raw, 'mutedWordsPref');
	const mutedWords = (mutedWordsPref?.items ?? []) as MutedWord[];
	const hiddenPosts = (find(raw, 'hiddenPostsPref')?.items ?? []) as string[];
	const adultContentEnabled = find(raw, 'adultContentPref')?.enabled === true;
	const labelers = ((find(raw, 'labelersPref')?.labelers ?? []) as { did: string }[]).map(
		(l) => l.did
	);

	// Labels are only acted on when their labeler has an entry here. Bluesky's own labeler
	// applies to everyone, signed out too, and so does every labeler the account subscribes
	// to: without a choice of its own per label, the global choice or the label's default holds.
	const byLabeler: Record<string, { labelPrefs: Record<string, LabelPreference> }> = {};
	for (const did of [BSKY_LABELER, ...labelers]) byLabeler[did] = { labelPrefs: {} };
	const moderation: ModerationPreferences = {
		adultContentEnabled,
		// The official app's defaults where atcute's differ: explicit adult content is left
		// out, not covered, until the account chooses otherwise.
		globalLabelPrefs: { porn: LabelPreference.Hide },
		prefsByLabelers: byLabeler as ModerationPreferences['prefsByLabelers'],
		keywordFilters: mutedWordsPref ? interpretMutedWordPreferences(mutedWordsPref as any) : [],
		hiddenPosts: hiddenPosts as any,
		temporaryMutes: []
	};
	for (const { label, labelerDid, visibility } of labels) {
		const pref =
			visibility === 'hide'
				? LabelPreference.Hide
				: visibility === 'warn'
					? LabelPreference.Warn
					: LabelPreference.Ignore;
		if (labelerDid) (byLabeler[labelerDid] ??= { labelPrefs: {} }).labelPrefs[label] = pref;
		else moderation.globalLabelPrefs![label] = pref;
	}

	return {
		raw,
		savedFeeds: saved?.length
			? saved.filter((f) => ['feed', 'list', 'timeline'].includes(f.type))
			: defaultFeeds(),
		adultContentEnabled,
		labels,
		labelers,
		mutedWords,
		hiddenPosts,
		feedView: {
			hideReplies: feedView?.hideReplies ?? false,
			hideRepliesByUnfollowed: feedView?.hideRepliesByUnfollowed ?? true,
			hideReposts: feedView?.hideReposts ?? false,
			hideQuotePosts: feedView?.hideQuotePosts ?? false
		},
		threadSort: sort === 'oldest' || sort === 'newest' ? sort : 'top',
		moderation
	};
}

/** Replace (or add) the single preference of a type, preserving everything else. */
export function setPref(
	raw: RawPref[],
	type: string,
	value: Record<string, unknown> | null,
	match?: (p: RawPref) => boolean
) {
	const $type = `app.bsky.actor.defs#${type}`;
	const rest = raw.filter((p) => !(p.$type === $type && (!match || match(p))));
	return value ? [...rest, { $type, ...value }] : rest;
}
