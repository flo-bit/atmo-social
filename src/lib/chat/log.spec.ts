import { describe, expect, it } from 'vitest';
import {
	adjustCount,
	counted,
	mergeFetched,
	mergeLatest,
	reduceConvo,
	reduceLists,
	reduceMessages,
	visibleMessages
} from './log.js';
import type { Convo, LogEvent, Message } from './types.js';

const T = 'chat.bsky.convo.defs#';
const me = 'did:plc:me';
const ada = { did: 'did:plc:ada' as const, handle: 'ada.test' as const };
const ctx = { viewer: me, reading: null };

const convo = (id: string, rev: string, more: Partial<Convo> = {}): Convo => ({
	id,
	rev,
	members: [],
	muted: false,
	unreadCount: 0,
	status: 'accepted',
	...more
});
const message = (
	id: string,
	rev: string,
	from: string = ada.did,
	more: Partial<Message> = {}
): Message => ({
	$type: `${T}messageView`,
	id,
	rev,
	text: id,
	sender: { did: from },
	sentAt: `2026-12-01T10:00:${rev.padStart(2, '0')}.000Z`,
	...more
});
const event = (kind: string, convoId: string, rev: string, more: Partial<LogEvent> = {}) =>
	({ $type: `${T}log${kind}`, convoId, rev, ...more }) as LogEvent;
const created = (convoId: string, rev: string, from: string = ada.did) =>
	event('CreateMessage', convoId, rev, { message: message(`m${rev}`, rev, from) });

describe('unread counts from the log', () => {
	it('counts a message from someone else, and not one of the viewer’s own', () => {
		const start = convo('a', '01');
		const theirs = reduceConvo(start, created('a', '02'), ctx).convo!;
		expect(theirs.unreadCount).toBe(1);
		expect((theirs.lastMessage as Message).id).toBe('m02');
		const mine = reduceConvo(theirs, created('a', '03', me), ctx).convo!;
		expect(mine.unreadCount).toBe(1);
		expect(mine.rev).toBe('03');
	});

	it('does not count an event twice: one no newer than the conversation is already in it', () => {
		// A fetched page already included this message.
		const fetched = convo('a', '05', { unreadCount: 1 });
		const out = reduceConvo(fetched, created('a', '05'), ctx);
		expect(out.convo).toBe(fetched);
		expect(reduceConvo(fetched, created('a', '04'), ctx).convo).toBe(fetched);
	});

	it('keeps the conversation being read at zero', () => {
		const start = convo('a', '01', { unreadCount: 2 });
		const out = reduceConvo(start, created('a', '02'), { viewer: me, reading: 'a' });
		expect(out.convo!.unreadCount).toBe(0);
	});

	it('clears on a read from this or another device', () => {
		const start = convo('a', '01', { unreadCount: 4 });
		for (const kind of ['ReadMessage', 'ReadConvo'])
			expect(reduceConvo(start, event(kind, 'a', '02'), ctx).convo!.unreadCount).toBe(0);
	});

	it('a read that is older than a message already counted changes nothing', () => {
		const start = convo('a', '05', { unreadCount: 1 });
		expect(reduceConvo(start, event('ReadMessage', 'a', '04'), ctx).convo).toBe(start);
	});

	it('the navigation counts conversations that are accepted, not muted and unread', () => {
		expect(counted(convo('a', '1', { unreadCount: 3 }))).toBe(true);
		expect(counted(convo('a', '1', { unreadCount: 3, muted: true }))).toBe(false);
		expect(counted(convo('a', '1', { unreadCount: 3, status: 'request' }))).toBe(false);
		expect(counted(convo('a', '1'))).toBe(false);
		const locked = { $type: `${T}groupConvo`, lockStatus: 'locked' } as Convo['kind'];
		expect(counted(convo('a', '1', { unreadCount: 3, kind: locked }))).toBe(false);
		const unread = convo('a', '1', { unreadCount: 2 });
		const read = convo('a', '2');
		expect(adjustCount(3, unread, read)).toBe(2);
		expect(adjustCount(3, read, unread)).toBe(4);
		// A second message in a conversation already unread does not add to it.
		expect(adjustCount(3, unread, { ...unread, unreadCount: 3 })).toBe(3);
		expect(adjustCount(1, unread, null)).toBe(0);
		expect(adjustCount(0, unread, read)).toBe(0);
		// 100 means "more than 99".
		expect(adjustCount(100, unread, read)).toBe(100);
	});
});

describe('conversation lists from the log', () => {
	const lists = () => ({
		accepted: [convo('a', '03'), convo('b', '02'), convo('c', '01')],
		request: [convo('r', '01', { status: 'request' })]
	});

	it('moves a conversation with a new message to the top', () => {
		const out = reduceLists(lists(), [created('c', '10')], ctx);
		expect(out.accepted.map((c) => c.id)).toEqual(['c', 'a', 'b']);
		expect(out.accepted[0].unreadCount).toBe(1);
		expect(out.refetch).toBe(false);
	});

	it('keeps the place of a conversation that was only read, muted or reacted to', () => {
		const start = lists();
		start.accepted[1] = convo('b', '02', { unreadCount: 2 });
		const out = reduceLists(
			start,
			[event('ReadMessage', 'b', '10'), event('MuteConvo', 'c', '11')],
			ctx
		);
		expect(out.accepted.map((c) => c.id)).toEqual(['a', 'b', 'c']);
		expect(out.accepted[1].unreadCount).toBe(0);
		expect(out.accepted[2].muted).toBe(true);
	});

	it('applies several events to one conversation in order', () => {
		const out = reduceLists(
			lists(),
			[created('b', '10'), created('b', '11'), created('b', '12', me)],
			ctx
		);
		expect(out.accepted[0]).toMatchObject({ id: 'b', unreadCount: 2, rev: '12' });
	});

	it('moves an accepted request to the chats', () => {
		const out = reduceLists(lists(), [event('AcceptConvo', 'r', '10')], ctx);
		expect(out.request).toEqual([]);
		expect(out.accepted[0]).toMatchObject({ id: 'r', status: 'accepted' });
	});

	it('drops a conversation the viewer left or was removed from', () => {
		const out = reduceLists(lists(), [event('LeaveConvo', 'a', '10')], ctx);
		expect(out.accepted.map((c) => c.id)).toEqual(['b', 'c']);
	});

	it('asks for the lists when an event concerns a conversation they do not hold', () => {
		expect(reduceLists(lists(), [event('BeginConvo', 'new', '10')], ctx).refetch).toBe(true);
		expect(reduceLists(lists(), [created('new', '10')], ctx).refetch).toBe(true);
		expect(reduceLists(lists(), [event('LeaveConvo', 'gone', '10')], ctx).refetch).toBe(false);
	});

	it('asks for a group again when its members, name or lock changed', () => {
		const line = { $type: `${T}systemMessageView`, id: 's1', rev: '10', sentAt: 'x' };
		const out = reduceLists(lists(), [event('AddMember', 'b', '10', { message: line })], ctx);
		expect([...out.reread]).toEqual(['b']);
		expect(out.accepted[0].id).toBe('b');
		// A line about the group is not an unread message.
		expect(out.accepted[0].unreadCount).toBe(0);
	});

	it('remembers the last reaction, and forgets it when taken back', () => {
		const m = message('m1', '10');
		const reaction = { value: '👍', sender: { did: ada.did }, createdAt: 'x' };
		const added = reduceLists(
			lists(),
			[event('AddReaction', 'a', '10', { message: m, reaction })],
			ctx
		);
		expect((added.accepted[0].lastReaction as any).reaction.value).toBe('👍');
		const removed = reduceLists(
			added,
			[event('RemoveReaction', 'a', '11', { message: m, reaction })],
			ctx
		);
		expect(removed.accepted[0].lastReaction).toBeUndefined();
	});
});

describe('one conversation’s messages from the log', () => {
	const held = [message('m1', '01'), message('m2', '02')];

	it('appends new messages once, in time order, and ignores other conversations', () => {
		const events = [created('a', '04'), created('a', '03'), created('b', '05'), created('a', '04')];
		expect(reduceMessages(held, events, 'a').map((m) => m.id)).toEqual(['m1', 'm2', 'm03', 'm04']);
	});

	it('returns the same list when nothing concerns it', () => {
		expect(reduceMessages(held, [created('b', '05'), event('ReadMessage', 'a', '06')], 'a')).toBe(
			held
		);
	});

	it('replaces a message when a reaction is added or removed', () => {
		const reaction = { value: '❤️', sender: { did: ada.did }, createdAt: 'x' };
		const withReaction = message('m2', '07', ada.did, { reactions: [reaction] });
		const added = reduceMessages(
			held,
			[event('AddReaction', 'a', '07', { message: withReaction, reaction })],
			'a'
		);
		expect(added[1].reactions).toHaveLength(1);
		const removed = reduceMessages(
			added,
			[event('RemoveReaction', 'a', '08', { message: message('m2', '08'), reaction })],
			'a'
		);
		expect(removed[1].reactions).toBeUndefined();
	});

	it('does not let an older event undo a newer view of a message', () => {
		const newer = [message('m1', '09', ada.did, { reactions: [{ value: '👍' }] })];
		const stale = event('AddReaction', 'a', '05', { message: message('m1', '05') });
		expect(reduceMessages(newer, [stale], 'a')[0].reactions).toHaveLength(1);
	});

	it('does not add a message only because someone reacted to it', () => {
		const old = message('m0', '09');
		const out = reduceMessages(held, [event('AddReaction', 'a', '09', { message: old })], 'a');
		expect(out).toBe(held);
	});

	it('removes a deleted message', () => {
		const deleted = { $type: `${T}deletedMessageView`, id: 'm1', rev: '09', sentAt: 'x' };
		expect(
			reduceMessages(held, [event('DeleteMessage', 'a', '09', { message: deleted })], 'a').map(
				(m) => m.id
			)
		).toEqual(['m2']);
	});

	it('adds the line for a join or a leave', () => {
		const line = {
			$type: `${T}systemMessageView`,
			id: 's1',
			rev: '09',
			sentAt: '2026-12-01T11:00:00.000Z'
		};
		const out = reduceMessages(held, [event('MemberJoin', 'a', '09', { message: line })], 'a');
		expect(out.at(-1)!.id).toBe('s1');
	});
});

describe('fetched pages next to what is held', () => {
	it('a response older than the log does not bring an unread count back', () => {
		const held = [convo('a', '09')];
		const stale = [convo('a', '07', { unreadCount: 2 }), convo('b', '03')];
		const out = mergeFetched(held, stale);
		expect(out[0]).toBe(held[0]);
		expect(out[1].id).toBe('b');
	});

	it('a conversation whose read is still being sent stays read', () => {
		const out = mergeFetched([], [convo('a', '07', { unreadCount: 2 })], new Set(['a']));
		expect(out[0].unreadCount).toBe(0);
	});

	it('a conversation that changed list locally is not put back', () => {
		const held = [convo('r', '09', { status: 'accepted' })];
		const stale = [convo('r', '07', { status: 'request' })];
		expect(mergeFetched(held, stale, new Set(), 'request')).toEqual([]);
	});

	it('the newest messages join an earlier visit’s, dropping what was deleted meanwhile', () => {
		const held = [message('m1', '01'), message('m2', '02'), message('m3', '03')];
		const page = [message('m4', '04'), message('m3', '03')];
		const out = mergeLatest(held, page, 'cursor');
		expect(out.replaced).toBe(false);
		// m2 is older than the page reaches and stays; nothing in the page's span is missing.
		expect(out.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4']);
		const gone = mergeLatest(held, [message('m4', '04'), message('m2', '02')], 'cursor');
		expect(gone.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm4']);
	});

	it('a page that does not reach the held messages replaces them', () => {
		const held = [message('m1', '01')];
		const out = mergeLatest(held, [message('m8', '08'), message('m9', '09')], 'cursor');
		expect(out).toMatchObject({ replaced: true, cursor: 'cursor' });
		expect(out.messages.map((m) => m.id)).toEqual(['m8', 'm9']);
	});
});

describe('messages on screen', () => {
	it('holds back a message that arrives through the log while its own send is unconfirmed', () => {
		const local = message('local:1', '01', me, { text: 'hi', delivery: 'sending' });
		const echoed = message('m9', '09', me, { text: 'hi' });
		const shown = visibleMessages([message('m1', '00'), echoed], [local], me);
		expect(shown.map((m) => m.id)).toEqual(['m1', 'local:1']);
		// Once confirmed, the outbox entry carries the server ID and is shown once.
		const confirmed = { ...echoed, sentAt: local.sentAt };
		expect(visibleMessages([message('m1', '00'), echoed], [confirmed], me)).toHaveLength(2);
	});

	it('keeps unconfirmed messages last, in the order written', () => {
		const first = message('local:1', '05', me, { delivery: 'failed' });
		const second = message('local:2', '06', me, { delivery: 'queued' });
		const later = message('m7', '07');
		expect(visibleMessages([later], [first, second], me).map((m) => m.id)).toEqual([
			'm7',
			'local:1',
			'local:2'
		]);
	});
});
