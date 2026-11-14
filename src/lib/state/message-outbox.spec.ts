import { describe, expect, it, vi } from 'vitest';
import { MessageOutbox } from './message-outbox.svelte.js';

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
const confirmed = (id: string, text = 'hello') => ({
	id,
	text,
	sentAt: new Date().toISOString(),
	sender: { did: 'did:plc:me' },
	$type: 'chat.bsky.convo.defs#messageView'
});

describe('message outbox', () => {
	it('shows a bubble synchronously, serializes rapid sends and reconciles by server ID', async () => {
		const first = deferred<ReturnType<typeof confirmed>>();
		const second = deferred<ReturnType<typeof confirmed>>();
		const send = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
		const outbox = new MessageOutbox(send);
		outbox.add('hello', [], 'did:plc:me');
		outbox.add('hello', [], 'did:plc:me');
		expect(outbox.messages).toHaveLength(2);
		expect(outbox.messages.map((message) => message.delivery)).toEqual(['sending', 'queued']);
		expect(send).toHaveBeenCalledTimes(1);
		first.resolve(confirmed('server-1'));
		await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
		second.resolve(confirmed('server-2'));
		await vi.waitFor(() => expect(outbox.sending).toBe(false));
		expect(outbox.messages.map((message) => message.id)).toEqual(['server-1', 'server-2']);
		outbox.reconcile([confirmed('server-1')]);
		expect(outbox.messages.map((message) => message.id)).toEqual(['server-2']);
	});

	it('retains failed text, retries only explicitly, and allows discarding a failure', async () => {
		const send = vi.fn().mockRejectedValue(new Error('Connection lost'));
		const outbox = new MessageOutbox(send);
		const id = outbox.add('do not lose this', [], 'did:plc:me');
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBe('failed'));
		expect(outbox.messages[0].text).toBe('do not lose this');
		expect(send).toHaveBeenCalledTimes(1);
		outbox.retry(id);
		await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(2));
		await vi.waitFor(() => expect(outbox.messages[0].delivery).toBe('failed'));
		outbox.discard(id);
		expect(outbox.messages).toEqual([]);
	});

	it('does not send queued work or apply a late response after an account change', async () => {
		const pending = deferred<ReturnType<typeof confirmed>>();
		let valid = true;
		const send = vi.fn(() => pending.promise);
		const outbox = new MessageOutbox(send, () => valid);
		outbox.add('first', [], 'did:plc:me');
		outbox.add('second', [], 'did:plc:me');
		valid = false;
		pending.resolve(confirmed('server-1'));
		await Promise.resolve();
		await Promise.resolve();
		expect(send).toHaveBeenCalledTimes(1);
		expect(outbox.messages[0].id).toMatch(/^local:/);
	});
});
