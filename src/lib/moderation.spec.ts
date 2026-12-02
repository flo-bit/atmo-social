import { describe, expect, it, vi } from 'vitest';

vi.mock('@atcute/bluesky-moderation', async (original) => {
	const actual = await original<typeof import('@atcute/bluesky-moderation')>();
	return { ...actual, moderatePost: vi.fn(actual.moderatePost) };
});
import { moderatePost } from '@atcute/bluesky-moderation';
import { leftOut, postUi } from './moderation.js';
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

describe('labels from Bluesky’s labeler', () => {
	const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
	const t = (name: string) => `app.bsky.actor.defs#${name}`;
	const label = (val: string, uri: string) => ({
		src: LABELER,
		uri,
		val,
		cts: '2026-01-01T00:00:00Z'
	});
	const labelled = (val: string) => {
		const post = view();
		return { ...post, labels: [label(val, post.uri)] };
	};
	const byLabelled = (val: string) => {
		const post = view();
		return { ...post, author: { ...post.author, labels: [label(val, post.author.did)] } };
	};
	const signedOut = () => ({ viewerDid: undefined, prefs: parsePrefs([]).moderation });
	// What the official app saves for most accounts: global choices, none per labeler.
	const globalOnly = (porn: string) => ({
		viewerDid: 'did:plc:viewer' as any,
		prefs: parsePrefs([
			{ $type: t('adultContentPref'), enabled: true },
			{ $type: t('contentLabelPref'), label: 'porn', visibility: porn },
			{ $type: t('labelersPref'), labelers: [] }
		]).moderation
	});
	const state = (post: unknown, options: any) => ({
		filtered: postUi(post, 'list', options).filters.length > 0,
		covered: postUi(post, 'view', options).blurs.length > 0,
		mediaCovered: postUi(post, 'media', options).blurs.length > 0,
		locked: postUi(post, 'view', options).noOverride || postUi(post, 'media', options).noOverride
	});

	it('apply when signed out', () => {
		expect(state(labelled('!hide'), signedOut())).toEqual({
			filtered: true,
			covered: true,
			mediaCovered: false,
			locked: true
		});
		expect(state(labelled('!warn'), signedOut())).toMatchObject({ filtered: false, covered: true });
		// Adult content is off without an account: left out of lists, media covered for good.
		expect(state(labelled('porn'), signedOut())).toEqual({
			filtered: true,
			covered: false,
			mediaCovered: true,
			locked: true
		});
		expect(state(labelled('graphic-media'), signedOut())).toMatchObject({
			filtered: true,
			mediaCovered: true
		});
		// A label on the account reaches its posts.
		expect(state(byLabelled('!hide'), signedOut())).toMatchObject({
			filtered: true,
			covered: true
		});
		expect(state(view(), signedOut())).toEqual({
			filtered: false,
			covered: false,
			mediaCovered: false,
			locked: false
		});
	});

	it('apply to an account with only global choices', () => {
		expect(state(labelled('porn'), globalOnly('warn'))).toEqual({
			filtered: false,
			covered: false,
			mediaCovered: true,
			locked: false
		});
		expect(state(labelled('porn'), globalOnly('hide'))).toMatchObject({
			filtered: true,
			mediaCovered: true
		});
		expect(state(labelled('porn'), globalOnly('ignore'))).toEqual({
			filtered: false,
			covered: false,
			mediaCovered: false,
			locked: false
		});
		expect(state(labelled('!hide'), globalOnly('warn'))).toMatchObject({
			filtered: true,
			covered: true,
			locked: true
		});
	});

	it('leave a labelled account’s posts on its own profile, and out of every other list', () => {
		const post = labelled('porn');
		expect(leftOut(post, signedOut())).toBe(true);
		expect(leftOut(post, signedOut(), 'did:plc:someoneelse')).toBe(true);
		expect(leftOut(post, signedOut(), post.author.did)).toBe(false);
		// Still covered there.
		expect(state(post, signedOut())).toMatchObject({ mediaCovered: true, locked: true });
		expect(leftOut(view(), signedOut())).toBe(false);
	});

	it('keep a post with no way past its filter out of its own profile too', () => {
		const hidden = labelled('!hide');
		expect(leftOut(hidden, signedOut(), hidden.author.did)).toBe(true);
		expect(leftOut(hidden, globalOnly('warn'), hidden.author.did)).toBe(true);
		const own = byLabelled('!no-unauthenticated');
		own.author.labels[0].src = own.author.did;
		expect(leftOut(own, signedOut(), own.author.did)).toBe(true);
		expect(leftOut(own, globalOnly('warn'), own.author.did)).toBe(false);
	});

	it('leave adult content out by default once it is on, as the official app does', () => {
		const adultOn = {
			viewerDid: 'did:plc:viewer' as any,
			prefs: parsePrefs([{ $type: t('adultContentPref'), enabled: true }]).moderation
		};
		expect(state(labelled('porn'), adultOn)).toMatchObject({ filtered: true, mediaCovered: true });
		expect(state(labelled('sexual'), adultOn)).toMatchObject({
			filtered: false,
			mediaCovered: true
		});
	});

	it('are ignored from a labeler the account does not follow', () => {
		const other = labelled('porn');
		other.labels[0].src = 'did:plc:someoneelse';
		expect(state(other, signedOut())).toMatchObject({ filtered: false, mediaCovered: false });
	});
});
