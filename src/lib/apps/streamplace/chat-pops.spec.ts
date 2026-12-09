import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '@atmo-dev/kit/streamplace';
import { nextExpiry, nextPops, popsFrom, type Pop } from './chat-pops.js';
import { keepsPlaying } from './watching.svelte.js';

let n = 0;
const message = (did: string, extra: Partial<ChatMessage> = {}): ChatMessage =>
	({
		uri: `at://${did}/place.stream.chat.message/${++n}`,
		cid: 'c',
		author: { did, handle: `${did}.test` },
		record: { text: 'hi', createdAt: '2026-12-09T00:00:00Z' },
		indexedAt: '2026-12-09T00:00:00Z',
		...extra
	}) as ChatMessage;

const options = (now: number, allows: (did: string) => boolean | undefined = () => true) => ({
	allows,
	self: 'me',
	now,
	time: 1000,
	max: 2
});

describe('nextPops', () => {
	it('shows only messages that come after it starts', () => {
		const old = message('a');
		const state = popsFrom([old]);
		const fresh = message('b');
		const pops = nextPops([], [old, fresh], state, options(0));
		expect(pops.map((pop) => pop.message)).toEqual([fresh]);
	});

	it('keeps the newest few and lets each go after its time', () => {
		const state = popsFrom([]);
		const [a, b, c] = [message('a'), message('b'), message('c')];
		let pops = nextPops([], [a, b, c], state, options(0));
		expect(pops.map((pop) => pop.message)).toEqual([b, c]);
		expect(nextExpiry(pops)).toBe(1000);
		pops = nextPops(pops, [a, b, c], state, options(1000));
		expect(pops).toEqual([]);
		expect(nextExpiry(pops)).toBeUndefined();
	});

	it('leaves out the viewer’s own, system, pending and deleted messages', () => {
		const state = popsFrom([]);
		const messages = [
			message('me'),
			message('a', { system: 'start' }),
			message('a', { pending: true }),
			message('a', { deleted: true })
		];
		expect(nextPops([], messages, state, options(0))).toEqual([]);
		expect(state.seen.size).toBe(4);
	});

	it('waits for the sender’s check, and passes over one that takes too long', () => {
		const state = popsFrom([]);
		const known = new Set<string>();
		const allows = (did: string) => (known.has(did) ? true : undefined);
		const a = message('a');
		const b = message('b');
		expect(nextPops([], [a, b], state, options(0, allows))).toEqual([]);
		known.add('a');
		const pops = nextPops([], [a, b], state, options(400, allows));
		expect(pops).toEqual([{ message: a, until: 1400 }]);
		// Checked only after a pop's whole time: too late, never shown.
		known.add('b');
		expect(nextPops(pops, [a, b], state, options(1000, allows)).map((p) => p.message)).toEqual([a]);
		expect(nextPops([], [a, b], state, options(1100, allows))).toEqual([]);
	});

	it('shows nothing of a sender who is not allowed or whose lookup failed', () => {
		const state = popsFrom([]);
		const verdicts: Record<string, boolean | undefined> = { blocked: false, failed: undefined };
		const allows = (did: string) => verdicts[did];
		const no = message('blocked');
		const failed = message('failed');
		expect(nextPops([], [no, failed], state, options(0, allows))).toEqual([]);
		expect(nextPops([], [no, failed], state, options(1000, allows))).toEqual([]);
		expect(state.seen.has(no.uri) && state.seen.has(failed.uri)).toBe(true);
	});

	it('takes away a shown message whose sender is blocked or muted meanwhile', () => {
		const state = popsFrom([]);
		let ok = true;
		const allows = () => ok;
		const a = message('a');
		const pops = nextPops([], [a], state, options(0, allows));
		expect(pops).toHaveLength(1);
		ok = false;
		expect(nextPops(pops, [a], state, options(10, allows))).toEqual([]);
	});

	it('takes away a message that left the chat (hidden, or its sender banned)', () => {
		const state = popsFrom([]);
		const a = message('a');
		const pops: Pop[] = nextPops([], [a], state, options(0));
		expect(pops).toHaveLength(1);
		expect(nextPops(pops, [], state, options(10))).toEqual([]);
	});
});

describe('keepsPlaying', () => {
	it('keeps only a live stream that plays', () => {
		const ok = { playing: true, live: true, paused: false, failed: false };
		expect(keepsPlaying(ok)).toBe(true);
		expect(keepsPlaying({ ...ok, live: false })).toBe(false);
		expect(keepsPlaying({ ...ok, paused: true })).toBe(false);
		expect(keepsPlaying({ ...ok, playing: false })).toBe(false);
		expect(keepsPlaying({ ...ok, failed: true })).toBe(false);
	});
});
