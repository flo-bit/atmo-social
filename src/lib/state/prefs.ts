import {
	interpretMutedWordPreferences,
	LabelPreference,
	type ModerationPreferences
} from '@atcute/bluesky-moderation';
import type { AppBskyActorDefs } from '@atcute/bluesky';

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

	const moderation: ModerationPreferences = {
		adultContentEnabled,
		globalLabelPrefs: {},
		prefsByLabelers: {},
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
		if (labelerDid) {
			const byLabeler = moderation.prefsByLabelers as Record<
				string,
				{ labelPrefs: Record<string, LabelPreference> }
			>;
			(byLabeler[labelerDid] ??= { labelPrefs: {} }).labelPrefs[label] = pref;
		} else moderation.globalLabelPrefs![label] = pref;
	}

	return {
		raw,
		savedFeeds: saved?.length
			? saved.filter((f) => ['feed', 'list', 'timeline'].includes(f.type))
			: defaultFeeds(),
		adultContentEnabled,
		labels,
		labelers: ((find(raw, 'labelersPref')?.labelers ?? []) as { did: string }[]).map((l) => l.did),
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
