import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../state/session.svelte.js', async () => {
	const { parsePrefs } = await import('../state/prefs.js');
	return {
		session: {
			did: 'did:plc:me',
			signedIn: true,
			prefsReady: true,
			unreadNotifications: 3,
			moderation: { viewerDid: 'did:plc:me', prefs: parsePrefs([]).moderation }
		}
	};
});
vi.mock('../state/persist.js', () => ({ persist: vi.fn(), persisted: () => undefined }));
vi.mock('../api.js', async (original) => ({
	...(await original<typeof import('../api.js')>()),
	get: vi.fn(),
	post: vi.fn()
}));

import { get, post } from '../api.js';
import { parsePrefs } from '../state/prefs.js';
import { dropPagers } from '../state/pager.svelte.js';
import { session } from '../state/session.svelte.js';
import { isSeen, markSeen, notificationPager, top } from './feed.svelte.js';

const me = 'did:plc:me';
const reply = (who: string, id: string, text = 'Hello') => {
	const uri = `at://did:plc:${who}/app.bsky.feed.post/${id}`;
	const author = { did: `did:plc:${who}`, handle: `${who}.test`, viewer: {} };
	return {
		notification: {
			uri,
			cid: 'bafy',
			author,
			reason: 'reply',
			record: {},
			isRead: false,
			indexedAt: '2026-12-01T12:00:00.000Z'
		},
		post: {
			$type: 'app.bsky.feed.defs#postView',
			uri,
			cid: 'bafy',
			author,
			record: { $type: 'app.bsky.feed.post', text, createdAt: '2026-12-01T12:00:00Z' },
			indexedAt: '2026-12-01T12:00:00Z'
		}
	};
};
/** The service: what it lists, and whether posts can be had. */
let listed: ReturnType<typeof reply>[];
let failPosts: boolean;

beforeEach(() => {
	vi.resetAllMocks();
	dropPagers();
	top.current = null;
	listed = [reply('a', 'one')];
	failPosts = false;
	Object.assign(session, {
		did: me,
		prefsReady: true,
		unreadNotifications: 3,
		moderation: { viewerDid: me, prefs: parsePrefs([]).moderation }
	});
	vi.mocked(get).mockImplementation((async (nsid: string) => {
		if (nsid === 'app.bsky.notification.listNotifications')
			return { notifications: listed.map((entry) => entry.notification) };
		if (failPosts) throw new Error('Lost');
		return { posts: listed.map((entry) => entry.post) };
	}) as any);
	vi.mocked(post).mockResolvedValue(undefined as any);
});

describe('marking as seen', () => {
	it('marks a complete first page once', async () => {
		await notificationPager('all').more();
		expect(top.current).not.toBeNull();
		expect(markSeen()).toBe(true);
		expect(post).toHaveBeenCalledTimes(1);
		expect(session.unreadNotifications).toBe(0);
		expect(isSeen()).toBe(true);
		expect(markSeen()).toBe(false);
		expect(post).toHaveBeenCalledTimes(1);
	});

	it('does not mark by an earlier page once a newer one came back incomplete', async () => {
		// Loaded ahead of a visit, and not marked: nobody has seen it.
		const pager = notificationPager('all');
		await pager.more();
		expect(top.current).not.toBeNull();
		// The visit's own load cannot get the posts.
		failPosts = true;
		await pager.refresh();
		expect(pager.items.map((item) => item.posts.length)).toEqual([0]);
		expect(top.current).toBeNull();
		expect(markSeen()).toBe(false);
		expect(post).not.toHaveBeenCalled();
		expect(session.unreadNotifications).toBe(3);
		// Loaded in full, it counts.
		failPosts = false;
		await pager.refresh();
		expect(markSeen()).toBe(true);
	});

	it('leaves the mark alone for the other tabs', async () => {
		await notificationPager('mentions').more();
		expect(top.current).toBeNull();
		expect(markSeen()).toBe(false);
	});
});

describe('preferences still loading', () => {
	it('waits for them before deciding which rows are left out', async () => {
		vi.useFakeTimers();
		try {
			listed = [reply('a', 'one'), reply('b', 'two', 'No spoilers please')];
			session.prefsReady = false;
			const pager = notificationPager('all');
			const loading = pager.more();
			await vi.advanceTimersByTimeAsync(300);
			expect(get).not.toHaveBeenCalled();
			// The account mutes a word; a stranger's reply with it gets no row.
			session.moderation = {
				viewerDid: me,
				prefs: parsePrefs([
					{
						$type: 'app.bsky.actor.defs#mutedWordsPref',
						items: [{ id: '1', value: 'spoilers', targets: ['content'] }]
					}
				]).moderation
			} as any;
			session.prefsReady = true;
			await vi.advanceTimersByTimeAsync(100);
			await loading;
			expect(pager.items.map((item) => item.authors[0].handle)).toEqual(['a.test']);
		} finally {
			vi.useRealTimers();
		}
	});
});
