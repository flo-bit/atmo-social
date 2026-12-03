import { describe, expect, it, vi } from 'vitest';
import type { Channel } from '@atmo-dev/kit/streamplace';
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
		chat.update();
		await vi.advanceTimersByTimeAsync(300);
		expect(lookup).toHaveBeenCalledTimes(2);
		vi.useRealTimers();
	});
});
