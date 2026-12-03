import { describe, expect, it } from 'vitest';
import { parsePrefs } from '../state/prefs.js';
import type { PostView } from '../types.js';
import { group, type Raw } from './group.js';
import { assemble, seen, visible, type Lookup } from './hydrate.js';

const LABELER = 'did:plc:ar7c4by46qjdydhdevvrndac';
const me = 'did:plc:me';
const t = (name: string) => `app.bsky.actor.defs#${name}`;
const label = (val: string, uri: string) => ({
	src: LABELER,
	uri,
	val,
	cts: '2026-01-01T00:00:00Z'
});
const options = (raw: any[] = []) => ({
	viewerDid: me as any,
	prefs: parsePrefs(raw).moderation
});
const muting = (word: string) =>
	options([
		{ $type: t('mutedWordsPref'), items: [{ id: '1', value: word, targets: ['content'] }] }
	]);

const author = (who: string, extra: { following?: boolean; labels?: string[] } = {}) => ({
	did: `did:plc:${who}`,
	handle: `${who}.test`,
	viewer: extra.following ? { following: `at://${me}/app.bsky.graph.follow/x` } : {},
	labels: (extra.labels ?? []).map((val) => label(val, `did:plc:${who}`))
});
const uri = (who: string, id: string) => `at://did:plc:${who}/app.bsky.feed.post/${id}`;
function post(
	who: string,
	id: string,
	extra: { text?: string; labels?: string[]; image?: boolean; following?: boolean } = {}
): PostView {
	return {
		$type: 'app.bsky.feed.defs#postView',
		uri: uri(who, id),
		cid: 'bafy',
		author: author(who, extra),
		record: {
			$type: 'app.bsky.feed.post',
			text: extra.text ?? 'A quiet afternoon',
			createdAt: '2026-12-01T12:00:00Z'
		},
		labels: (extra.labels ?? []).map((val) => label(val, uri(who, id))),
		embed: extra.image
			? {
					$type: 'app.bsky.embed.images#view',
					images: [{ thumb: 't.jpg', fullsize: 'f.jpg', alt: '' }]
				}
			: undefined,
		indexedAt: '2026-12-01T12:00:00Z'
	} as unknown as PostView;
}
let serial = 0;
function n(
	reason: string,
	who: string,
	extra: {
		uri?: string;
		subject?: string;
		following?: boolean;
		labels?: string[];
		read?: boolean;
	} = {}
): Raw {
	return {
		uri: extra.uri ?? `at://did:plc:${who}/app.bsky.feed.like/${serial++}`,
		cid: 'bafy',
		author: author(who, extra),
		reason,
		reasonSubject: extra.subject,
		record: extra.subject ? { subject: { uri: extra.subject } } : {},
		isRead: extra.read ?? true,
		indexedAt: '2026-12-01T12:00:00Z'
	} as Raw;
}
const lookup = (posts: PostView[], failed: string[] = []): Lookup => ({
	posts: new Map(posts.map((p) => [p.uri, p])),
	failed: new Set(failed),
	names: new Map()
});

describe('visible', () => {
	it('shows ordinary accounts, and labelled ones the reader follows', () => {
		expect(visible(n('like', 'a'), options())).toBe(true);
		const muted = { ...n('like', 'a'), author: { ...author('a'), viewer: { muted: true } } } as Raw;
		expect(visible(muted, options())).toBe(false);
		const followed = {
			...n('like', 'a'),
			author: { ...author('a', { following: true }), viewer: { muted: true, following: 'at://x' } }
		} as unknown as Raw;
		expect(visible(followed, options())).toBe(true);
	});

	it('hides an account moderators hid, followed or not', () => {
		expect(visible(n('like', 'a', { labels: ['!hide'] }), options())).toBe(false);
		expect(visible(n('like', 'a', { labels: ['!hide'], following: true }), options())).toBe(false);
	});
});

describe('assemble', () => {
	const alert = (who: string, id: string) =>
		n('subscribed-post', who, { uri: uri(who, id), following: true });

	it('leaves a post alert with a muted word out, though the account is followed', () => {
		const rows = group([alert('a', 'one'), alert('a', 'two')]);
		const posts = [
			post('a', 'one', { text: 'No spoilers please', following: true }),
			post('a', 'two', { following: true })
		];
		const { items } = assemble(rows, lookup(posts), muting('spoilers'));
		expect(items).toHaveLength(1);
		expect(items[0].posts.map((p) => p.uri)).toEqual([uri('a', 'two')]);
		expect(items[0].postCount).toBe(1);
		// With every post muted there is no row at all.
		expect(assemble(rows, lookup([posts[0]]), muting('spoilers')).items).toEqual([]);
	});

	it('keeps a reply with a muted word from someone followed, and drops a stranger’s', () => {
		const reply = (who: string, following: boolean) =>
			n('reply', who, { uri: uri(who, 'r'), following });
		const text = { text: 'No spoilers please' };
		const friend = assemble(
			group([reply('a', true)]),
			lookup([post('a', 'r', { ...text, following: true })]),
			muting('spoilers')
		);
		expect(friend.items).toHaveLength(1);
		const stranger = assemble(
			group([reply('b', false)]),
			lookup([post('b', 'r', text)]),
			muting('spoilers')
		);
		expect(stranger.items).toEqual([]);
	});

	it('drops a reply that was deleted, and says the page is complete', () => {
		const rows = group([
			n('reply', 'a', { uri: uri('a', 'gone') }),
			n('like', 'b', { subject: uri('me', 'p') })
		]);
		const { items, complete } = assemble(rows, lookup([]), options());
		expect(items.map((item) => item.kind)).toEqual(['like']);
		expect(complete).toBe(true);
	});

	it('keeps a reply whose post could not be loaded, and says the page is not complete', () => {
		const rows = group([
			n('reply', 'a', { uri: uri('a', 'r'), read: false }),
			n('like', 'b', { subject: uri('me', 'p') })
		]);
		const { items, complete } = assemble(
			rows,
			lookup([], [uri('a', 'r'), uri('me', 'p')]),
			options()
		);
		expect(complete).toBe(false);
		expect(items.map((item) => [item.kind, item.posts.length, item.uri, item.unread])).toEqual([
			['reply', 0, uri('a', 'r'), true],
			['like', 0, uri('me', 'p'), false]
		]);
		expect(items[0].postCount).toBe(1);
	});

	it('gives a row a new id once its post has loaded', () => {
		const rows = group([n('reply', 'a', { uri: uri('a', 'r') })]);
		const before = assemble(rows, lookup([], [uri('a', 'r')]), options()).items[0];
		const after = assemble(rows, lookup([post('a', 'r')]), options()).items[0];
		expect(after.key).toBe(before.key);
		expect(after.id).not.toBe(before.id);
	});
});

describe('seen', () => {
	it('clears the mark and changes the id, once', () => {
		const rows = group([n('like', 'a', { subject: uri('me', 'p'), read: false })]);
		const [item] = assemble(rows, lookup([post('me', 'p')]), options()).items;
		const read = assemble(
			group([{ ...n('like', 'a', { subject: uri('me', 'p') }), uri: rows[0].key.slice(5) } as Raw]),
			lookup([post('me', 'p')]),
			options()
		).items[0];
		const after = seen(item);
		expect(after.unread).toBe(false);
		// The same id the service's read row gets, so a later check sees no change.
		expect(after.id).toBe(read.id);
		expect(seen(after)).toBe(after);
	});
});
