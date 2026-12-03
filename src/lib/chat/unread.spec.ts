import { describe, expect, it } from 'vitest';
import { countUnread } from './store.svelte.js';
import type { Convo } from './types.js';

const convo = (more: Partial<Convo> = {}): Convo => ({
	id: 'a',
	rev: '1',
	members: [],
	muted: false,
	unreadCount: 0,
	status: 'accepted',
	...more
});

describe('S9: the navigation count has one source, the loaded chats', () => {
	it('counts conversations, not messages; not muted or locked ones', () => {
		const locked = { $type: 'chat.bsky.convo.defs#groupConvo', lockStatus: 'locked' };
		expect(
			countUnread([
				convo({ unreadCount: 7 }),
				convo({ unreadCount: 1 }),
				convo(),
				convo({ unreadCount: 3, muted: true }),
				convo({ unreadCount: 3, kind: locked as Convo['kind'] })
			])
		).toBe(2);
		expect(countUnread([])).toBe(0);
	});

	it('R4: for a group’s admin, unread requests to join count, as in the service’s count', () => {
		const group = (n: number) =>
			({
				$type: 'chat.bsky.convo.defs#groupConvo',
				lockStatus: 'unlocked',
				unreadJoinRequestCount: n
			}) as Convo['kind'];
		expect(countUnread([convo({ kind: group(2) }), convo({ kind: group(0) })])).toBe(1);
	});
});
