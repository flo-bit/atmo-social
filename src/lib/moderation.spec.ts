import { describe, expect, it, vi } from 'vitest';

vi.mock('@atcute/bluesky-moderation', async (original) => {
	const actual = await original<typeof import('@atcute/bluesky-moderation')>();
	return { ...actual, moderatePost: vi.fn(actual.moderatePost) };
});
import { moderatePost } from '@atcute/bluesky-moderation';
import { postUi } from './moderation.js';
import { parsePrefs } from './state/prefs.js';

const view = () => ({
	$type: 'app.bsky.feed.defs#postView',
	uri: 'at://did:plc:author/app.bsky.feed.post/test',
	cid: 'test',
	author: { did: 'did:plc:author', handle: 'author.test' },
	record: { $type: 'app.bsky.feed.post', text: 'Hello', createdAt: '2026-11-18T12:00:00Z' },
	indexedAt: '2026-11-18T12:00:00Z'
});

describe('post moderation cache', () => {
	it('shares one decision across contexts and recalculates when preferences change', () => {
		vi.mocked(moderatePost).mockClear();
		const post = view();
		const options = { viewerDid: undefined, prefs: parsePrefs([]).moderation };
		const first = postUi(post, 'list', options);
		expect(first.filters).toEqual([]);
		expect(postUi(post, 'list', options)).toBe(first);
		postUi(post, 'media', options);
		postUi(post, 'view', options);
		expect(moderatePost).toHaveBeenCalledTimes(1);
		postUi(post, 'list', { viewerDid: undefined, prefs: parsePrefs([]).moderation });
		expect(moderatePost).toHaveBeenCalledTimes(2);
		postUi(view(), 'list', options);
		expect(moderatePost).toHaveBeenCalledTimes(3);
	});
});
