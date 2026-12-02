import type { AppBskyNotificationDefs } from '@atcute/bluesky';

export type Preferences = AppBskyNotificationDefs.Preferences;
export type Name = Exclude<keyof Preferences, '$type' | 'chat'>;
export type Preference =
	AppBskyNotificationDefs.Preference | AppBskyNotificationDefs.FilterablePreference;

/** The settings shown, in order. A row can stand for several preferences kept the same. */
export const ROWS: readonly { label: string; names: readonly [Name, ...Name[]] }[] = [
	{ label: 'Likes', names: ['like'] },
	{ label: 'New followers', names: ['follow'] },
	{ label: 'Replies', names: ['reply'] },
	{ label: 'Mentions', names: ['mention'] },
	{ label: 'Quotes', names: ['quote'] },
	{ label: 'Reposts', names: ['repost'] },
	{ label: 'Likes of your reposts', names: ['likeViaRepost'] },
	{ label: 'Reposts of your reposts', names: ['repostViaRepost'] },
	{ label: 'Post alerts', names: ['subscribedPost'] },
	{ label: 'Everything else', names: ['starterpackJoined', 'verified', 'unverified'] }
];

/** Whether a preference can be narrowed to people the account follows. */
export const filterable = (
	preference: Preference
): preference is AppBskyNotificationDefs.FilterablePreference => 'include' in preference;

/** The update that changes one row, for `putPreferencesV2`: only the preferences it stands for. */
export function change(
	preferences: Preferences,
	names: readonly Name[],
	patch: { list?: boolean; push?: boolean; include?: 'all' | 'follows' }
): Partial<Record<Name, Preference>> {
	const { include, ...channels } = patch;
	return Object.fromEntries(
		names.map((name) => {
			const current = preferences[name] as Preference;
			return [
				name,
				{ ...current, ...channels, ...(include && filterable(current) ? { include } : {}) }
			];
		})
	);
}
