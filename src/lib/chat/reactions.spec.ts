import { describe, expect, it, vi } from 'vitest';
import {
	Reactions,
	atLimit,
	groupReactions,
	isSingleEmoji,
	withReaction
} from './reactions.svelte.js';
import type { Message, Reaction } from './types.js';

const me = 'did:plc:me';
const r = (value: string, did = me): Reaction => ({ value, sender: { did }, createdAt: 'x' });
const message = (reactions?: Reaction[]): Message => ({
	$type: 'chat.bsky.convo.defs#messageView',
	id: 'm1',
	sentAt: 'x',
	text: 'hi',
	sender: { did: 'did:plc:ada' },
	reactions
});
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}

describe('reactions', () => {
	it('groups by emoji with counts, who reacted and the viewer’s own', () => {
		const groups = groupReactions([r('👍', 'a'), r('❤️'), r('👍', 'b'), r('👍', 'a')], me);
		expect(groups).toEqual([
			{ value: '👍', count: 2, mine: false, senders: ['a', 'b'] },
			{ value: '❤️', count: 1, mine: true, senders: [me] }
		]);
	});

	it('accepts one emoji, however many code points', () => {
		for (const value of ['👍', '❤️', '👨‍👩‍👧', '🏳️‍🌈', '🇩🇪', '👍🏽', '1️⃣'])
			expect(isSingleEmoji(value), value).toBe(true);
		for (const value of ['', 'a', '👍👍', 'ok', ' '])
			expect(isSingleEmoji(value), value).toBe(false);
	});

	it('adds and removes only the viewer’s own reaction', () => {
		const start = [r('👍', 'a'), r('👍')];
		expect(withReaction(start, me, '👍', false)).toEqual([r('👍', 'a')]);
		expect(withReaction(start, me, '👍', true)).toBe(start);
		expect(withReaction(start, me, '😂', true, 'x')).toEqual([...start, r('😂')]);
	});

	it('shows a reaction at once and keeps the server’s message when it is saved', async () => {
		const gate = deferred<Message>();
		const done = vi.fn();
		const reactions = new Reactions(
			() => gate.promise,
			() => me,
			done
		);
		const m = message([r('👍', 'a')]);
		expect(reactions.toggle(m, '❤️')).toBe(true);
		expect(groupReactions(reactions.view(m), me).map((g) => [g.value, g.mine])).toEqual([
			['👍', false],
			['❤️', true]
		]);
		const saved = message([r('👍', 'a'), r('❤️')]);
		gate.resolve(saved);
		await vi.waitFor(() => expect(done).toHaveBeenCalledWith(saved));
		// Nothing of the viewer's is pending any more: the view is the server's.
		expect(reactions.view(saved)).toBe(saved.reactions);
	});

	it('rolls back when saving fails, and says so', async () => {
		const gate = deferred<Message>();
		const failed = vi.fn();
		const reactions = new Reactions(
			() => gate.promise,
			() => me,
			undefined,
			failed
		);
		const m = message([r('👍', 'a')]);
		reactions.toggle(m, '❤️');
		expect(reactions.view(m)).toHaveLength(2);
		gate.reject(new Error('offline'));
		await vi.waitFor(() => expect(failed).toHaveBeenCalled());
		expect(reactions.view(m)).toBe(m.reactions);
	});

	it('rolls a failed removal back to the reaction being there', async () => {
		const reactions = new Reactions(
			() => Promise.reject(new Error('no')),
			() => me
		);
		const m = message([r('❤️')]);
		reactions.toggle(m, '❤️');
		expect(reactions.view(m)).toEqual([]);
		await vi.waitFor(() => expect(reactions.view(m)).toBe(m.reactions));
	});

	it('settles quick taps on one emoji into the last one, one request at a time', async () => {
		const gates = [deferred<Message>(), deferred<Message>()];
		const send = vi.fn((_m: Message, _v: string, on: boolean) => gates[on ? 0 : 1].promise);
		const reactions = new Reactions(send, () => me);
		const m = message();
		reactions.toggle(m, '👍'); // on
		reactions.toggle(m, '👍'); // off again, while the first request is out
		expect(reactions.view(m)).toEqual([]);
		expect(send).toHaveBeenCalledTimes(1);
		gates[0].resolve(message([r('👍')]));
		await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
		expect(send.mock.calls[1][2]).toBe(false);
		gates[1].resolve(message());
		await vi.waitFor(() => expect(reactions.view(message([r('👍')]))).toHaveLength(1));
	});

	it('sends nothing for a tap taken back before the first request went out', async () => {
		const gate = deferred<Message>();
		const send = vi.fn<(m: Message, v: string, on: boolean) => Promise<Message>>(
			() => gate.promise
		);
		const reactions = new Reactions(send, () => me);
		const m = message();
		reactions.toggle(m, '👍');
		reactions.toggle(m, '👍');
		reactions.toggle(m, '👍');
		gate.resolve(message([r('👍')]));
		await vi.waitFor(() => expect(reactions.view(message())).toEqual([]));
		expect(send).toHaveBeenCalledTimes(1);
	});

	it('respects the limit of five per message, counting unsaved ones', () => {
		const reactions = new Reactions(
			() => new Promise(() => {}),
			() => me
		);
		const m = message(['1️⃣', '2️⃣', '3️⃣', '4️⃣'].map((v) => r(v)));
		expect(atLimit(m.reactions, me)).toBe(false);
		expect(reactions.toggle(m, '👍')).toBe(true);
		expect(reactions.refusal(m, '😂')).toMatch(/5/);
		expect(reactions.toggle(m, '😂')).toBe(false);
		// One already given can still be taken back, which makes room.
		expect(reactions.toggle(m, '1️⃣')).toBe(true);
		expect(reactions.refusal(m, '😂')).toBeUndefined();
		// Others' reactions do not count towards the viewer's limit.
		const crowded = message(['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣'].map((v) => r(v, 'a')));
		expect(reactions.refusal(crowded, '👍')).toBeUndefined();
	});

	it('refuses text and messages that are not sent yet', () => {
		const reactions = new Reactions(
			() => new Promise(() => {}),
			() => me
		);
		expect(reactions.toggle(message(), 'ok')).toBe(false);
		expect(reactions.toggle({ ...message(), id: 'local:1' }, '👍')).toBe(false);
	});
});
