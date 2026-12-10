import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
	stored: new Map<string, { data: unknown; at: number }>(),
	session: { did: 'did:plc:alice' as string | null }
}));

vi.mock('#lib/state/persist.js', () => ({
	persist: (key: string, data: unknown) => mocks.stored.set(key, { data, at: Date.now() }),
	persisted: (key: string) => mocks.stored.get(key),
	forget: (key: string) => mocks.stored.delete(key)
}));
vi.mock('#lib/state/session.svelte.js', () => ({ session: mocks.session }));

const { clearSeen, isSeen, markSeen, SEEN_KEY, SEEN_LIMIT, SEEN_MAX_AGE } =
	await import('./seen.js');

const uri = (n: number) => `at://did:plc:a/site.standard.document/doc${n}`;

beforeEach(() => {
	mocks.session.did = 'did:plc:alice';
	clearSeen();
	mocks.stored.clear();
});

describe('seen Atmosphere items', () => {
	it('remembers marked items and keeps them on this device', () => {
		expect(isSeen(uri(1))).toBe(false);
		markSeen(uri(1));
		expect(isSeen(uri(1))).toBe(true);
		expect(mocks.stored.get(SEEN_KEY)?.data).toEqual([[uri(1), expect.any(Number)]]);
	});

	it('is kept for each account', () => {
		markSeen(uri(1));
		const alices = mocks.stored.get(SEEN_KEY);
		// Another account starts from its own cache, which does not have Alice's list.
		mocks.stored.clear();
		mocks.session.did = 'did:plc:bob';
		expect(isSeen(uri(1))).toBe(false);
		markSeen(uri(2));

		// Back to Alice, whose cache is loaded again.
		mocks.stored.set(SEEN_KEY, alices!);
		mocks.session.did = 'did:plc:alice';
		expect(isSeen(uri(1))).toBe(true);
		expect(isSeen(uri(2))).toBe(false);
	});

	it('notes nothing when signed out', () => {
		mocks.session.did = null;
		markSeen(uri(1));
		expect(isSeen(uri(1))).toBe(false);
		expect(mocks.stored.size).toBe(0);
	});

	it('keeps a few hundred, dropping the oldest and those older than a week', () => {
		const now = Date.now();
		markSeen(uri(-1), now - SEEN_MAX_AGE - 1);
		for (let i = 0; i < SEEN_LIMIT + 10; i++) markSeen(uri(i), now);
		expect(isSeen(uri(-1))).toBe(false);
		expect(isSeen(uri(0))).toBe(false);
		expect(isSeen(uri(9))).toBe(false);
		expect(isSeen(uri(10))).toBe(true);
		expect((mocks.stored.get(SEEN_KEY)?.data as unknown[]).length).toBe(SEEN_LIMIT);

		// Entries read back from the cache that have aged out are dropped too.
		clearSeen();
		mocks.stored.set(SEEN_KEY, {
			at: now,
			data: [[uri(1000), now - SEEN_MAX_AGE - 1], [uri(1001), now], ['broken']]
		});
		expect(isSeen(uri(1000))).toBe(false);
		expect(isSeen(uri(1001))).toBe(true);
	});
});
