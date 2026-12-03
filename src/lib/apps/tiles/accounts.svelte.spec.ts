import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';

const session = vi.hoisted(() => ({
	did: 'did:plc:viewer' as string | null,
	prefsReady: true,
	moderation: {} as any
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session }));
vi.mock('#lib/state/shadow.svelte.js', () => ({ currentAuthor: (profile: unknown) => profile }));
const lookUp = vi.hoisted(() => vi.fn());
vi.mock('./authors.js', () => ({ lookUp }));

const { accountChanged } = await import('#lib/state/account-change.js');
const { KEEP, accountOf, rememberAccount } = await import('./accounts.svelte.js');

const profile = (n: number) =>
	({ did: `did:plc:${String(n).padStart(24, 'a')}`, handle: `${n}.test`, viewer: {} }) as any;
const settle = () => new Promise((resolve) => setTimeout(resolve));

afterEach(() => {
	accountChanged();
	lookUp.mockReset();
});

describe('the accounts kept for mini-app cards, past the limit', () => {
	it('let go of the oldest that no card reads, and keep what a card on screen reads', async () => {
		lookUp.mockImplementation(() => new Promise(() => {}));
		const shown = profile(0);
		rememberAccount(shown);
		// A card on screen, reading its author.
		const seen: unknown[] = [];
		const stop = $effect.root(() => {
			$effect(() => {
				seen.push(accountOf(shown.did));
			});
		});
		flushSync();
		expect(seen).toEqual([shown]);
		// A busy chat: many more senders than are kept.
		for (let n = 1; n <= KEEP + 50; n++) rememberAccount(profile(n));
		flushSync();
		// Still known: the card did not turn back to "not known", and nothing was looked up.
		expect(seen).toEqual([shown]);
		expect(accountOf(shown.did)).toBe(shown);
		// The oldest unread went; the newest are there.
		expect(accountOf(profile(1).did)).toBeUndefined();
		expect(accountOf(profile(KEEP + 50).did)).toEqual(profile(KEEP + 50));
		stop();
		// Svelte lets go of a subscription a moment after the last reader.
		await settle();
		// No longer on screen: it may go like any other.
		for (let n = KEEP + 51; n <= 2 * KEEP + 100; n++) rememberAccount(profile(n));
		expect(accountOf(shown.did)).toBeUndefined();
	});

	it('are forgotten when the account changes, and asked for again for the next', async () => {
		const someone = profile(7);
		rememberAccount(someone);
		expect(accountOf(someone.did)).toBe(someone);
		session.did = 'did:plc:other';
		accountChanged();
		session.did = 'did:plc:viewer';
		lookUp.mockResolvedValue(someone);
		expect(accountOf(someone.did)).toBeUndefined();
		await settle();
		expect(lookUp).toHaveBeenCalledWith(someone.did);
	});
});
