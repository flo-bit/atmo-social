import { describe as suite, expect, it } from 'vitest';
import { describe, group, kindOf, wanted, WINDOW, type Raw } from './group.js';

const NOW = Date.parse('2026-12-01T12:00:00.000Z');
const HOUR = 3600_000;
const me = 'did:plc:me';
const post = (id: string, did = me) => `at://${did}/app.bsky.feed.post/${id}`;
let serial = 0;

/** A notification from `who`, `hours` ago. */
function n(
	reason: string,
	who: string,
	hours: number,
	extra: {
		subject?: string;
		record?: object;
		uri?: string;
		read?: boolean;
		following?: boolean;
	} = {}
): Raw {
	const did = `did:plc:${who}`;
	return {
		uri: extra.uri ?? `at://${did}/app.bsky.feed.like/${serial++}`,
		cid: 'bafy',
		author: {
			did,
			handle: `${who}.test`,
			viewer: extra.following ? { following: `at://${me}/app.bsky.graph.follow/x` } : {}
		},
		reason,
		reasonSubject: extra.subject,
		record: extra.record ?? {},
		isRead: extra.read ?? true,
		indexedAt: new Date(NOW - hours * HOUR).toISOString()
	} as Raw;
}
const like = (who: string, hours: number, id: string, read = true) =>
	n('like', who, hours, { subject: post(id), record: { subject: { uri: post(id) } }, read });
const names = (row: { authors: { handle: string }[] }) =>
	row.authors.map((a) => a.handle.split('.')[0]);

suite('group', () => {
	it('puts people who liked the same post in one row, newest first', () => {
		const rows = group([like('a', 1, 'p'), like('b', 2, 'p'), like('c', 3, 'p')]);
		expect(rows).toHaveLength(1);
		expect(rows[0].kind).toBe('like');
		expect(names(rows[0])).toEqual(['a', 'b', 'c']);
		expect(rows[0].posts).toEqual([post('p')]);
		expect(rows[0].at).toBe(new Date(NOW - HOUR).toISOString());
	});

	it('keeps likes and reposts of a post apart, and likes of different posts', () => {
		const rows = group([
			like('a', 1, 'p'),
			n('repost', 'b', 2, { subject: post('p') }),
			like('c', 3, 'q')
		]);
		expect(rows.map((r) => r.kind)).toEqual(['like', 'repost', 'like']);
	});

	it('lists someone once who liked, unliked and liked again', () => {
		const rows = group([like('a', 1, 'p'), like('a', 2, 'p'), like('b', 3, 'p')]);
		expect(names(rows[0])).toEqual(['a', 'b']);
	});

	it('starts a new row for the same post after two days', () => {
		const rows = group([like('a', 1, 'p'), like('b', 1 + WINDOW / HOUR + 1, 'p')]);
		expect(rows).toHaveLength(2);
	});

	it('is unread when any notification in the row is', () => {
		const rows = group([like('a', 1, 'p'), like('b', 2, 'p', false), like('c', 3, 'q')]);
		expect(rows.map((r) => r.unread)).toEqual([true, false]);
	});

	it('puts one person who liked several posts in one row', () => {
		const rows = group([
			like('a', 1, 'p'),
			like('a', 2, 'q'),
			like('a', 3, 'r'),
			like('b', 4, 's')
		]);
		expect(rows).toHaveLength(2);
		expect(rows[0].posts).toEqual([post('p'), post('q'), post('r')]);
		expect(names(rows[0])).toEqual(['a']);
		expect(describe(rows[0]).action).toBe('liked 3 of your posts');
	});

	it('leaves a post several people liked out of one person’s row', () => {
		const rows = group([like('a', 1, 'p'), like('b', 2, 'p'), like('a', 3, 'q')]);
		expect(rows.map((r) => [names(r), r.posts])).toEqual([
			[['a', 'b'], [post('p')]],
			[['a'], [post('q')]]
		]);
	});

	it('groups followers, whether or not the reader follows them now', () => {
		// Following someone today does not say who followed first: an old follower whom the
		// reader followed later is not "following back".
		const rows = group([
			n('follow', 'a', 1),
			n('follow', 'b', 2, { following: true }),
			n('follow', 'c', 3)
		]);
		expect(rows.map((r) => [r.kind, names(r)])).toEqual([['follow', ['a', 'b', 'c']]]);
		expect(describe(rows[0]).action).toBe('followed you');
	});

	it('shows a follow back alone when the service says it is one', () => {
		const rows = group([n('follow', 'a', 1), n('follow-back', 'b', 2), n('follow', 'c', 3)]);
		expect(rows.map((r) => [r.kind, names(r)])).toEqual([
			['follow', ['a', 'c']],
			['follow-back', ['b']]
		]);
	});

	it('keeps replies, mentions and quotes apart, each with its post', () => {
		const rows = group(
			['reply', 'mention', 'quote', 'reply'].map((reason, i) =>
				n(reason, 'a', i, { uri: post(`r${i}`, 'did:plc:a'), subject: post('p') })
			)
		);
		expect(rows.map((r) => r.kind)).toEqual(['reply', 'mention', 'quote', 'reply']);
		expect(rows.map((r) => r.posts[0])).toEqual(
			[0, 1, 2, 3].map((i) => post(`r${i}`, 'did:plc:a'))
		);
	});

	it('groups post alerts by account', () => {
		const alert = (who: string, hours: number, id: string) =>
			n('subscribed-post', who, hours, { uri: post(id, `did:plc:${who}`) });
		const rows = group([alert('a', 1, 'x'), alert('b', 2, 'y'), alert('a', 3, 'z')]);
		expect(rows.map((r) => [names(r), r.posts.length])).toEqual([
			[['a'], 2],
			[['b'], 1]
		]);
		expect(describe(rows[0]).action).toBe('posted 2 times');
	});

	it('takes the post of a like through a repost from the record, and groups by the repost', () => {
		const repost = `at://${me}/app.bsky.feed.repost/r`;
		const original = post('theirs', 'did:plc:z');
		const via = (who: string, hours: number) =>
			n('like-via-repost', who, hours, {
				subject: repost,
				record: { subject: { uri: original }, via: { uri: repost } }
			});
		const rows = group([via('a', 1), via('b', 2)]);
		expect(rows).toHaveLength(1);
		expect(rows[0].posts).toEqual([original]);
		expect(describe(rows[0]).action).toBe('liked your repost');
	});

	it('tells a liked feed from a liked post', () => {
		const feed = `at://${me}/app.bsky.feed.generator/f`;
		const rows = group([
			n('like', 'a', 1, { subject: feed }),
			n('like', 'b', 2, { subject: feed })
		]);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ kind: 'feed-like', target: feed, posts: [] });
	});

	it('groups people who joined through the same starter pack', () => {
		const pack = (id: string) => `at://${me}/app.bsky.graph.starterpack/${id}`;
		const rows = group([
			n('starterpack-joined', 'a', 1, { subject: pack('one') }),
			n('starterpack-joined', 'b', 2, { subject: pack('one') }),
			n('starterpack-joined', 'c', 3, { subject: pack('two') })
		]);
		expect(rows.map((r) => [names(r), r.target])).toEqual([
			[['a', 'b'], pack('one')],
			[['c'], pack('two')]
		]);
	});

	it('shows verification and reasons it does not know as rows of their own', () => {
		const rows = group([
			n('verified', 'a', 1),
			n('unverified', 'a', 2),
			n('contact-match', 'b', 3),
			n('something-new', 'c', 4),
			n('something-new', 'd', 5)
		]);
		expect(rows.map((r) => r.kind)).toEqual([
			'verified',
			'unverified',
			'contact-match',
			'unknown',
			'unknown'
		]);
		expect(describe(rows[3]).action).toBe('sent you a notification');
	});

	it('survives a notification with no record or subject', () => {
		const bare = { ...n('like', 'a', 1), record: null, reasonSubject: undefined } as unknown as Raw;
		const rows = group([bare, n('repost', 'b', 2)]);
		expect(rows.map((r) => [r.kind, r.posts])).toEqual([
			['like', []],
			['repost', []]
		]);
	});

	it('gives every row a different key', () => {
		const rows = group([
			like('a', 1, 'p'),
			n('repost', 'a', 2, { subject: post('p') }),
			n('follow', 'a', 3),
			like('b', 100, 'p')
		]);
		expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
	});

	it('keeps every notification apart when asked to', () => {
		const rows = group(
			[n('follow', 'a', 1), n('follow', 'b', 2), like('c', 3, 'p'), like('d', 4, 'p')],
			{
				together: false
			}
		);
		expect(rows.map(names)).toEqual([['a'], ['b'], ['c'], ['d']]);
	});

	it('handles a long list quickly', () => {
		const many = Array.from({ length: 2000 }, (_, i) => like(`u${i % 400}`, i / 10, `p${i % 37}`));
		const started = performance.now();
		const rows = group(many);
		expect(performance.now() - started).toBeLessThan(500);
		expect(rows.length).toBeLessThan(many.length);
	});
});

suite('kindOf', () => {
	it('maps reasons to kinds', () => {
		expect(kindOf(n('like', 'a', 1, { subject: post('p') }))).toBe('like');
		expect(kindOf(n('follow', 'a', 1))).toBe('follow');
		expect(kindOf(n('follow', 'a', 1, { following: true }))).toBe('follow');
		expect(kindOf(n('follow-back', 'a', 1))).toBe('follow-back');
		expect(kindOf(n('repost-via-repost', 'a', 1))).toBe('repost-via-repost');
		expect(kindOf(n('subscribed-post', 'a', 1))).toBe('subscribed-post');
		expect(kindOf(n('toString', 'a', 1))).toBe('unknown');
	});
});

suite('describe', () => {
	const people = (count: number) =>
		Array.from({ length: count }, (_, i) => ({ did: `did:plc:${i}`, handle: `${i}.test` }));
	const said = (count: number) => describe({ kind: 'like', authors: people(count), posts: ['p'] });

	it('names one or two people and counts the rest', () => {
		expect([said(1).names.length, said(1).others]).toEqual([1, 0]);
		expect([said(2).names.length, said(2).others]).toEqual([2, 0]);
		expect([said(3).names.length, said(3).others]).toEqual([1, 2]);
		expect([said(40).names.length, said(40).others]).toEqual([1, 39]);
	});

	it('has words for every kind', () => {
		const kinds = [
			'like',
			'repost',
			'like-via-repost',
			'repost-via-repost',
			'feed-like',
			'follow',
			'follow-back',
			'starterpack-joined',
			'verified',
			'unverified',
			'contact-match',
			'reply',
			'mention',
			'quote',
			'subscribed-post',
			'unknown'
		] as const;
		for (const kind of kinds)
			expect(describe({ kind, authors: people(1), posts: [] }).action).toMatch(/\w/);
	});
});

suite('wanted', () => {
	it('asks for each post once and caps a long row', () => {
		const rows = group([
			like('a', 1, 'p'),
			n('repost', 'b', 2, { subject: post('p'), record: { subject: { uri: post('p') } } }),
			...Array.from({ length: 30 }, (_, i) => like('c', 3 + i / 10, `q${i}`))
		]);
		const uris = wanted(rows);
		expect(uris.filter((uri) => uri === post('p'))).toHaveLength(1);
		expect(uris).toHaveLength(11);
	});
});
