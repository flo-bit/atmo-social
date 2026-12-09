import { describe, expect, it, vi } from 'vitest';
import type { Channel } from '@atmo-dev/kit/streamplace';
import { ApiError } from '#lib/api.js';
import { moderateChat } from './chat-moderation.js';

vi.mock('#lib/state/session.svelte.js', () => ({
	session: { did: 'did:plc:me', moderation: { viewerDid: 'did:plc:me', prefs: undefined } }
}));
vi.mock('#lib/state/shadow.svelte.js', () => ({
	profileState: (profile: any) => ({
		blocking: profile.viewer?.blocking ?? null,
		blockedBy: profile.viewer?.blockedBy ?? false,
		muted: profile.viewer?.muted ?? false
	})
}));
vi.mock('./moderation.js', () => ({
	streamVerdict: (profile: any) =>
		profile.viewer?.blocking
			? { hidden: 'Blocked' }
			: profile.viewer?.muted
				? { muted: 'Muted' }
				: {},
	listed: (verdict: any) => !verdict.hidden && !verdict.muted
}));
vi.mock('./api.js', () => ({ authorsOf: vi.fn(), current: (profile: unknown) => profile }));
const rememberAccount = vi.hoisted(() => vi.fn());
vi.mock('#lib/apps/tiles/accounts.svelte.js', () => ({ rememberAccount }));

const fakeChannel = (dids: string[]) => {
	const banned: string[] = [];
	const channel = {
		authors: new Map(dids.map((did) => [did, { handle: did }])),
		banLocally: (did: string) => banned.push(did)
	} as unknown as Channel;
	return { channel, banned };
};

describe('moderateChat', () => {
	it('hides blocked and muted chatters on this screen, and looks each one up once', async () => {
		vi.useFakeTimers();
		const { channel, banned } = fakeChannel(['did:plc:a', 'did:plc:b', 'did:plc:c', 'did:plc:me']);
		const lookup = vi.fn(async (dids: string[]) => {
			const viewer: Record<string, object> = {
				'did:plc:a': { blocking: 'at://x' },
				'did:plc:b': { muted: true }
			};
			return new Map(dids.map((did) => [did, { did, viewer: viewer[did] ?? {} } as any]));
		});
		const chat = moderateChat(channel, lookup);
		chat.update();
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		expect(lookup).toHaveBeenCalledTimes(1);
		// The viewer's own messages are never looked up.
		expect(lookup.mock.calls[0][0]).toEqual(['did:plc:a', 'did:plc:b', 'did:plc:c']);
		expect(banned).toEqual(['did:plc:a', 'did:plc:b']);
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		expect(lookup).toHaveBeenCalledTimes(1);
		chat.stop();
		vi.useRealTimers();
	});

	it('asks again after a failed lookup', async () => {
		vi.useFakeTimers();
		const { channel } = fakeChannel(['did:plc:a']);
		const lookup = vi.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValue(new Map());
		const chat = moderateChat(channel, lookup);
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		// Not at once: after a pause.
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		expect(lookup).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(5000);
		expect(lookup).toHaveBeenCalledTimes(2);
		vi.useRealTimers();
	});

	it('keeps every sender checked, for the mini-app cards in their messages', async () => {
		vi.useFakeTimers();
		const { channel } = fakeChannel(['did:plc:a', 'did:plc:gone']);
		const a = { did: 'did:plc:a', viewer: {} } as any;
		let down = true;
		const lookup = vi.fn(async () => {
			if (down) throw new Error('down');
			return new Map([['did:plc:a', a]]);
		});
		const chat = moderateChat(channel, lookup);
		// Not checked yet: not there, which is not the same as cleared.
		expect(chat.senders.has('did:plc:a')).toBe(false);
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		// A lookup that failed: known as failed, until it is asked again.
		expect(chat.senders.get('did:plc:a')).toBeNull();
		down = false;
		await vi.advanceTimersByTimeAsync(5000);
		expect(chat.senders.get('did:plc:a')).toBe(a);
		// An account the app view does not have stays failed.
		expect(chat.senders.get('did:plc:gone')).toBeNull();
		// A card whose author is a sender does not look them up again.
		expect(rememberAccount).toHaveBeenCalledWith(a);
		chat.stop();
		vi.useRealTimers();
	});

	it('allows a sender only once checked and cleared, never after a failed lookup', async () => {
		vi.useFakeTimers();
		const { channel } = fakeChannel(['did:plc:a', 'did:plc:b', 'did:plc:c']);
		let down = true;
		const lookup = vi.fn(async (dids: string[]) => {
			if (down) throw new Error('down');
			return new Map(
				dids.map((did) => [did, { did, viewer: did === 'did:plc:b' ? { muted: true } : {} } as any])
			);
		});
		const chat = moderateChat(channel, lookup);
		expect(chat.allows('did:plc:a')).toBeUndefined();
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		// Failed: known as failed, but not cleared.
		expect(chat.senders.has('did:plc:a')).toBe(true);
		expect(chat.allows('did:plc:a')).toBeUndefined();
		down = false;
		await vi.advanceTimersByTimeAsync(5000);
		expect(chat.allows('did:plc:a')).toBe(true);
		expect(chat.allows('did:plc:b')).toBe(false);
		// A mute made later, on the profile as the chat keeps it, counts at once.
		(chat.senders.get('did:plc:c') as any).viewer = { muted: true };
		expect(chat.allows('did:plc:c')).toBe(false);
		chat.stop();
		vi.useRealTimers();
	});

	it('never checks the viewer, whose own cards need no check', async () => {
		vi.useFakeTimers();
		const { channel } = fakeChannel(['did:plc:me']);
		const lookup = vi.fn(async () => new Map());
		const chat = moderateChat(channel, lookup);
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		expect(lookup).not.toHaveBeenCalled();
		expect(chat.senders.size).toBe(0);
		vi.useRealTimers();
	});

	it('never runs two checks at once: senders who come meanwhile wait for the first', async () => {
		vi.useFakeTimers();
		const { channel } = fakeChannel(['did:plc:a']);
		let open = 0;
		let most = 0;
		const lookup = vi.fn(async (dids: string[]) => {
			most = Math.max(most, ++open);
			await new Promise((resolve) => setTimeout(resolve, 2000));
			open--;
			return new Map(dids.map((did) => [did, { did, viewer: {} } as any]));
		});
		const chat = moderateChat(channel, lookup);
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		(channel.authors as Map<string, unknown>).set('did:plc:b', {});
		chat.update();
		await vi.advanceTimersByTimeAsync(600);
		(channel.authors as Map<string, unknown>).set('did:plc:c', {});
		chat.update();
		await vi.advanceTimersByTimeAsync(5000);
		expect(most).toBe(1);
		expect(lookup.mock.calls.map(([dids]) => dids)).toEqual([
			['did:plc:a'],
			['did:plc:b', 'did:plc:c']
		]);
		expect([...chat.senders.keys()].sort()).toEqual(['did:plc:a', 'did:plc:b', 'did:plc:c']);
		chat.stop();
		vi.useRealTimers();
	});

	it('waits as long as the app view asks after a 429, and keeps waiting longer after failures', async () => {
		vi.useFakeTimers();
		const { channel } = fakeChannel(['did:plc:a']);
		const lookup = vi
			.fn()
			.mockRejectedValueOnce(new ApiError('RateLimit', undefined, 429, 20_000))
			.mockRejectedValueOnce(new Error('down'))
			.mockRejectedValueOnce(new Error('down'))
			.mockResolvedValue(new Map());
		const chat = moderateChat(channel, lookup);
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		expect(lookup).toHaveBeenCalledTimes(1);
		// New senders do not cut the pause short.
		(channel.authors as Map<string, unknown>).set('did:plc:b', {});
		chat.update();
		await vi.advanceTimersByTimeAsync(19_000);
		expect(lookup).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1000);
		expect(lookup).toHaveBeenCalledTimes(2);
		// Then longer each time: 10 s, then 20 s.
		await vi.advanceTimersByTimeAsync(9000);
		expect(lookup).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1000);
		expect(lookup).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(19_000);
		expect(lookup).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(1000);
		expect(lookup).toHaveBeenCalledTimes(4);
		chat.stop();
		vi.useRealTimers();
	});

	it('writes nothing once stopped, even when an answer comes later', async () => {
		vi.useFakeTimers();
		const { channel, banned } = fakeChannel(['did:plc:a']);
		const lookup = vi.fn(async () => {
			await new Promise((resolve) => setTimeout(resolve, 1000));
			return new Map([['did:plc:a', { did: 'did:plc:a', viewer: { blocking: 'at://x' } } as any]]);
		});
		const chat = moderateChat(channel, lookup);
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		chat.stop();
		await vi.advanceTimersByTimeAsync(2000);
		expect(chat.senders.size).toBe(0);
		expect(banned).toEqual([]);
		vi.useRealTimers();
	});
});
