import { describe, expect, it, vi } from 'vitest';
import {
	MessageOutbox,
	OFFLINE_LIMIT,
	findDelivered,
	type OutgoingMessage
} from './message-outbox.svelte.js';
import type { Message } from '../chat/types.js';

const me = 'did:plc:me';
const server = (
	id: string,
	text: string,
	sentAt = new Date().toISOString(),
	did = me
): Message => ({
	$type: 'chat.bsky.convo.defs#messageView',
	id,
	text,
	sentAt,
	sender: { did }
});

describe('S8: messages written offline', () => {
	it('wait without a connection and go out in order when it returns soon', async () => {
		let online = false;
		const send = vi.fn(async (m: OutgoingMessage) => server(`s-${m.text}`, m.text));
		const outbox = new MessageOutbox(
			send,
			() => true,
			() => online
		);
		outbox.add('one', [], me);
		outbox.add('two', [], me);
		await Promise.resolve();
		expect(send).not.toHaveBeenCalled();
		expect(outbox.messages.map((m) => m.delivery)).toEqual(['queued', 'queued']);
		online = true;
		outbox.resume();
		await vi.waitFor(() => expect(outbox.sending).toBe(false));
		expect(send.mock.calls.map((c) => c[0].text)).toEqual(['one', 'two']);
	});

	it('are not sent on their own after ten minutes: all of them need a tap', async () => {
		let online = false;
		let now = Date.now();
		const send = vi.fn(async (m: OutgoingMessage) => server(`s-${m.text}`, m.text));
		const find = vi.fn();
		const outbox = new MessageOutbox(
			send,
			() => true,
			() => online,
			find,
			() => now
		);
		outbox.add('old', [], me);
		outbox.add('newer', [], me);
		now += OFFLINE_LIMIT + 1000;
		online = true;
		outbox.resume();
		await Promise.resolve();
		expect(send).not.toHaveBeenCalled();
		// The later one would otherwise overtake the first.
		expect(outbox.messages.map((m) => [m.delivery, m.unsent])).toEqual([
			['failed', true],
			['failed', true]
		]);
		outbox.retry(outbox.messages[0].id);
		await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
		// Never tried, so there is nothing to look for in the conversation.
		expect(find).not.toHaveBeenCalled();
		expect(send.mock.calls[0][0].text).toBe('old');
	});
});

describe('S8: retrying after an unconfirmed delivery', () => {
	it('does not send again when the first attempt arrived', async () => {
		const send = vi.fn().mockRejectedValueOnce(new Error('lost'));
		const arrived = server('m9', 'hello');
		const find = vi.fn(async () => arrived);
		const outbox = new MessageOutbox(
			send,
			() => true,
			() => true,
			find
		);
		outbox.add('hello', [], me);
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBe('failed'));
		outbox.retry(outbox.messages[0].id);
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBeUndefined());
		expect(send).toHaveBeenCalledTimes(1);
		expect(outbox.messages[0].id).toBe('m9');
	});

	it('sends again when it did not arrive', async () => {
		const send = vi
			.fn()
			.mockRejectedValueOnce(new Error('lost'))
			.mockResolvedValueOnce(server('m10', 'hello'));
		const outbox = new MessageOutbox(
			send,
			() => true,
			() => true,
			async () => undefined
		);
		outbox.add('hello', [], me);
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBe('failed'));
		outbox.retry(outbox.messages[0].id);
		await vi.waitFor(() => expect(outbox.messages[0].id).toBe('m10'));
		expect(send).toHaveBeenCalledTimes(2);
	});

	it('stays failed, unsent, when the conversation cannot be checked', async () => {
		const send = vi.fn().mockRejectedValueOnce(new Error('lost'));
		const find = vi.fn().mockRejectedValue(new Error('offline'));
		const outbox = new MessageOutbox(
			send,
			() => true,
			() => true,
			find
		);
		outbox.add('hello', [], me);
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBe('failed'));
		outbox.retry(outbox.messages[0].id);
		await vi.waitFor(() => expect(find).toHaveBeenCalled());
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBe('failed'));
		expect(send).toHaveBeenCalledTimes(1);
	});

	it('two identical messages that both failed are matched to two different arrivals', async () => {
		const send = vi.fn().mockRejectedValue(new Error('lost'));
		const there = [server('m1', 'ok'), server('m2', 'ok')];
		const find = vi.fn(async (m: OutgoingMessage, taken: ReadonlySet<string>) =>
			findDelivered(there, m, me, taken)
		);
		const outbox = new MessageOutbox(
			send,
			() => true,
			() => true,
			find
		);
		outbox.add('ok', [], me);
		outbox.add('ok', [], me);
		await vi.waitFor(() =>
			expect(outbox.messages.map((m) => m.delivery)).toEqual(['failed', 'failed'])
		);
		for (const m of outbox.messages) outbox.retry(m.id);
		await vi.waitFor(() => expect(outbox.sending).toBe(false));
		expect(outbox.messages.map((m) => m.id)).toEqual(['m1', 'm2']);
		expect(send).toHaveBeenCalledTimes(2);
	});

	it('a message the log brings after its answer was lost counts as sent, without a tap', async () => {
		const send = vi.fn().mockRejectedValueOnce(new Error('lost'));
		const outbox = new MessageOutbox(send);
		outbox.add('hello', [], me);
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBe('failed'));
		outbox.adopt([server('m9', 'hello')], me);
		expect(outbox.messages.map((m) => [m.id, m.delivery])).toEqual([['m9', undefined]]);
		outbox.reconcile([server('m9', 'hello')]);
		expect(outbox.messages).toEqual([]);
	});

	it('recognises its own message: same text, mine, not older than when it was written', () => {
		const at = '2026-12-03T10:00:00.000Z';
		const local = { ...server('local:1', 'hi', at), delivery: 'failed' } as OutgoingMessage;
		const later = '2026-12-03T10:00:02.000Z';
		expect(findDelivered([server('m1', 'hi', later)], local, me)?.id).toBe('m1');
		// Said the same thing an hour before: not this one.
		expect(
			findDelivered([server('m0', 'hi', '2026-12-03T09:00:00.000Z')], local, me)
		).toBeUndefined();
		expect(findDelivered([server('m1', 'hi', later, 'did:plc:ada')], local, me)).toBeUndefined();
		expect(findDelivered([server('m1', 'hi!', later)], local, me)).toBeUndefined();
		expect(findDelivered([server('m1', 'hi', later)], local, me, new Set(['m1']))).toBeUndefined();
		// R3: of two with the same text, the one sent nearest to when this was written.
		const far = server('m3', 'hi', '2026-12-03T10:00:40.000Z');
		expect(findDelivered([far, server('m1', 'hi', later)], local, me)?.id).toBe('m1');
	});
});
