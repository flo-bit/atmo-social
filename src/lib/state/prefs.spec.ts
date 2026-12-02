import { describe, expect, it } from 'vitest';
import { BSKY_LABELER } from '../api.js';
import { DISCOVER, parsePrefs, setPref, type RawPref } from './prefs.js';

const t = (name: string) => `app.bsky.actor.defs#${name}`;

describe('parsePrefs', () => {
	it('falls back to Following and Discover without saved feeds', () => {
		const prefs = parsePrefs([]);
		expect(prefs.savedFeeds.map((f) => f.value)).toEqual(['following', DISCOVER]);
		expect(prefs.feedView.hideRepliesByUnfollowed).toBe(true);
		expect(prefs.threadSort).toBe('top');
		expect(prefs.adultContentEnabled).toBe(false);
	});

	it('reads saved feeds, feed view, labels and muted words', () => {
		const raw: RawPref[] = [
			{
				$type: t('savedFeedsPrefV2'),
				items: [
					{
						id: 'a',
						type: 'feed',
						value: 'at://did:plc:a/app.bsky.feed.generator/x',
						pinned: true
					},
					{ id: 'b', type: 'unknown-kind', value: 'y', pinned: true }
				]
			},
			{ $type: t('feedViewPref'), feed: 'home', hideReposts: true },
			{ $type: t('feedViewPref'), feed: 'other', hideReplies: true },
			{ $type: t('threadViewPref'), sort: 'newest' },
			{ $type: t('adultContentPref'), enabled: true },
			{ $type: t('contentLabelPref'), label: 'porn', visibility: 'warn' },
			{ $type: t('contentLabelPref'), label: 'spam', labelerDid: 'did:plc:l', visibility: 'hide' },
			{ $type: t('labelersPref'), labelers: [{ did: 'did:plc:l' }] },
			{ $type: t('mutedWordsPref'), items: [{ id: '1', value: 'spoilers', targets: ['content'] }] }
		];
		const prefs = parsePrefs(raw);
		expect(prefs.savedFeeds).toHaveLength(1);
		expect(prefs.feedView).toMatchObject({ hideReposts: true, hideReplies: false });
		expect(prefs.threadSort).toBe('newest');
		expect(prefs.labelers).toEqual(['did:plc:l']);
		expect(prefs.mutedWords[0].value).toBe('spoilers');
		expect(prefs.moderation.adultContentEnabled).toBe(true);
		expect(prefs.moderation.globalLabelPrefs).toEqual({ porn: 'warn' });
		expect(prefs.moderation.prefsByLabelers).toEqual({
			[BSKY_LABELER]: { labelPrefs: {} },
			'did:plc:l': { labelPrefs: { spam: 'hide' } }
		});
		expect(prefs.moderation.keywordFilters).toHaveLength(1);
	});

	it('follows Bluesky’s labeler with no preferences at all, as when signed out', () => {
		expect(parsePrefs([]).moderation.prefsByLabelers).toEqual({
			[BSKY_LABELER]: { labelPrefs: {} }
		});
	});

	it('follows every subscribed labeler, with or without choices of its own', () => {
		const prefs = parsePrefs([
			{ $type: t('labelersPref'), labelers: [{ did: 'did:plc:a' }, { did: 'did:plc:b' }] },
			{ $type: t('contentLabelPref'), label: 'porn', visibility: 'warn' },
			{ $type: t('contentLabelPref'), label: 'rude', labelerDid: 'did:plc:b', visibility: 'warn' },
			{ $type: t('contentLabelPref'), label: 'porn', labelerDid: BSKY_LABELER, visibility: 'hide' }
		]);
		expect(prefs.moderation.prefsByLabelers).toEqual({
			[BSKY_LABELER]: { labelPrefs: { porn: 'hide' } },
			'did:plc:a': { labelPrefs: {} },
			'did:plc:b': { labelPrefs: { rude: 'warn' } }
		});
		expect(prefs.moderation.globalLabelPrefs).toEqual({ porn: 'warn' });
	});
});

describe('setPref', () => {
	it('replaces only the matching preference and keeps unknown ones', () => {
		const raw: RawPref[] = [
			{ $type: t('feedViewPref'), feed: 'home', hideReposts: true },
			{ $type: t('feedViewPref'), feed: 'other', hideReplies: true },
			{ $type: 'com.example.unknown', keep: 1 }
		];
		const next = setPref(
			raw,
			'feedViewPref',
			{ feed: 'home', hideReposts: false },
			(p) => p.feed === 'home'
		);
		expect(next).toEqual([
			{ $type: t('feedViewPref'), feed: 'other', hideReplies: true },
			{ $type: 'com.example.unknown', keep: 1 },
			{ $type: t('feedViewPref'), feed: 'home', hideReposts: false }
		]);
		expect(setPref(next, 'feedViewPref', null)).toEqual([
			{ $type: 'com.example.unknown', keep: 1 }
		]);
	});
});
