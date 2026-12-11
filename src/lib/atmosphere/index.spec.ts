import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AtmosphereItem } from './types.js';

const {
	mockSignedIn,
	mockWaitForAuth,
	mockSourceKey,
	mockEnabledKinds,
	mockFetchSkeleton,
	mockHydrateBatch,
	seen
} = vi.hoisted(() => ({
	mockSignedIn: vi.fn(() => true),
	mockWaitForAuth: vi.fn(() => Promise.resolve()),
	mockSourceKey: vi.fn(() => 'atmo:foryou:all'),
	mockEnabledKinds: vi.fn(() => ['blog', 'event', 'grain', 'livestream']),
	mockFetchSkeleton: vi.fn(),
	mockHydrateBatch: vi.fn(),
	seen: new Set<string>()
}));

vi.mock('#lib/api.js', () => ({ signedIn: mockSignedIn, waitForAuth: mockWaitForAuth }));
vi.mock('./foryou.js', () => ({
	atmosphereSourceKey: mockSourceKey,
	enabledAtmosphereKinds: mockEnabledKinds,
	fetchForYouSkeleton: mockFetchSkeleton
}));
vi.mock('./seen.js', () => ({ isSeen: (uri: string) => seen.has(uri) }));
vi.mock('./hydrate.js', () => ({
	hydrateAtmosphereBatch: mockHydrateBatch
}));

import { atmospherePages } from './index.js';

const makeBlogItem = (n: number): AtmosphereItem =>
	({
		kind: 'blog',
		uri: `at://did:plc:a/site.standard.document/doc${n}`,
		rkey: `doc${n}`,
		author: { did: 'did:plc:a', handle: 'a.test' },
		covered: false,
		post: { rkey: `doc${n}`, title: `Doc ${n}` },
		inline: 'readers'
	}) as unknown as AtmosphereItem;

describe('atmospherePages', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockSignedIn.mockReturnValue(true);
		mockSourceKey.mockReturnValue('atmo:foryou:all');
		mockWaitForAuth.mockResolvedValue(undefined);
		mockEnabledKinds.mockReturnValue(['blog', 'event', 'grain', 'livestream']);
		seen.clear();
	});

	it('does not hydrate a pending skeleton when the account or enabled kinds change', async () => {
		const load = atmospherePages({ provider: 'foryou' });
		mockFetchSkeleton.mockImplementationOnce(async () => {
			mockSourceKey.mockReturnValue('atmo:foryou:other');
			return { feed: [{ record: makeBlogItem(1).uri }] };
		});
		expect(await load(undefined)).toEqual({ items: [] });
		expect(mockHydrateBatch).not.toHaveBeenCalled();
	});

	it('buffers one skeleton fetch across multiple hydrated slices and resets on undefined cursor', async () => {
		const entries = Array.from({ length: 25 }, (_, i) => ({
			record: `at://did:plc:a/site.standard.document/doc${i}`
		}));
		mockFetchSkeleton.mockResolvedValue({ feed: entries, cursor: 'up-2' });
		mockHydrateBatch.mockImplementation(async (chunk: { record: string }[]) =>
			chunk.slice(0, 6).map((entry) => {
				const n = Number(entry.record.split('doc')[1]);
				return makeBlogItem(n);
			})
		);

		const load = atmospherePages({ provider: 'foryou' });

		// Page 1 consumes 10 entries from the 25-entry buffer (gets 6 >= 5), leaves 15 buffered.
		const p1 = await load(undefined);
		expect(p1.items).toHaveLength(6);
		expect(p1.cursor).toBe('1');
		expect(mockFetchSkeleton).toHaveBeenCalledTimes(1);
		expect(mockHydrateBatch).toHaveBeenCalledTimes(1);

		// Page 2 consumes the next 10 entries from buffer without hitting foryou.club again.
		const p2 = await load(p1.cursor);
		expect(p2.items).toHaveLength(6);
		expect(p2.cursor).toBe('2');
		expect(mockFetchSkeleton).toHaveBeenCalledTimes(1);
		expect(mockHydrateBatch).toHaveBeenCalledTimes(2);

		// Refresh (cursor === undefined) resets buffer and fetches fresh skeleton without cursor.
		const refreshed = await load(undefined);
		expect(refreshed.items).toHaveLength(6);
		expect(refreshed.cursor).toBe('1');
		expect(mockFetchSkeleton).toHaveBeenCalledTimes(2);
		expect(mockFetchSkeleton).toHaveBeenLastCalledWith({
			kinds: ['blog', 'event', 'grain', 'livestream'],
			limit: 25,
			cursor: undefined
		});
	});

	it('does not hydrate buffered items after cancellation during an extra skeleton read', async () => {
		const controller = new AbortController();
		const feed = [1, 2, 3].map((n) => ({ record: makeBlogItem(n).uri }));
		seen.add(feed[0].record);
		seen.add(feed[1].record);
		mockFetchSkeleton
			.mockResolvedValueOnce({ feed, cursor: 'more' })
			.mockImplementationOnce(async () => {
				controller.abort();
				throw controller.signal.reason;
			});
		const load = atmospherePages({ provider: 'foryou' }, controller.signal);
		expect(await load(undefined)).toEqual({ items: [] });
		expect(mockFetchSkeleton).toHaveBeenCalledTimes(2);
		expect(mockHydrateBatch).not.toHaveBeenCalled();
	});

	it('stops after the current hydration slice when a mix is cancelled', async () => {
		const controller = new AbortController();
		const feed = Array.from({ length: 20 }, (_, n) => ({ record: makeBlogItem(n).uri }));
		mockFetchSkeleton.mockResolvedValueOnce({ feed, cursor: 'more' });
		mockHydrateBatch.mockImplementationOnce(async () => {
			controller.abort();
			return [makeBlogItem(1)];
		});
		const load = atmospherePages({ provider: 'foryou' }, controller.signal);
		expect(await load(undefined)).toEqual({ items: [] });
		expect(mockHydrateBatch).toHaveBeenCalledTimes(1);
		expect(mockFetchSkeleton).toHaveBeenCalledTimes(1);
	});

	it('hydrates up to 2 slices per page when the first slice yields fewer than 5 items', async () => {
		const entries = Array.from({ length: 20 }, (_, i) => ({
			record: `at://did:plc:a/site.standard.document/doc${i}`
		}));
		mockFetchSkeleton.mockResolvedValueOnce({ feed: entries, cursor: undefined });
		mockHydrateBatch
			.mockResolvedValueOnce([makeBlogItem(0), makeBlogItem(1)])
			.mockResolvedValueOnce([makeBlogItem(10), makeBlogItem(11)]);

		const load = atmospherePages({ provider: 'foryou' });
		const page = await load(undefined);

		expect(mockHydrateBatch).toHaveBeenCalledTimes(2);
		expect(page.items).toHaveLength(4);
		// Buffer is now empty and upstream had no cursor.
		expect(page.cursor).toBeUndefined();
	});

	it('fails open when foryou.club throws or when signed out / no kinds enabled', async () => {
		mockFetchSkeleton.mockRejectedValueOnce(new Error('502 Bad Gateway'));
		const load = atmospherePages({ provider: 'foryou' });

		expect(await load(undefined)).toEqual({ items: [], cursor: undefined });

		mockSignedIn.mockReturnValue(false);
		expect(await load(undefined)).toEqual({ items: [], cursor: undefined });
		expect(mockFetchSkeleton).toHaveBeenCalledTimes(1);

		mockSignedIn.mockReturnValue(true);
		mockEnabledKinds.mockReturnValue([]);
		expect(await load(undefined)).toEqual({ items: [], cursor: undefined });
		expect(mockFetchSkeleton).toHaveBeenCalledTimes(1);
	});

	it('passes shared seenUris and seenLiveStreamers across pages and clears them on refresh', async () => {
		mockFetchSkeleton.mockResolvedValue({
			feed: Array.from({ length: 15 }, (_, i) => ({
				record: `at://did:plc:a/site.standard.document/doc${i}`
			})),
			cursor: undefined
		});

		const observedSizes: { uris: number; streamers: number }[] = [];
		mockHydrateBatch.mockImplementation(
			async (
				chunk: { record: string }[],
				opts: { seenUris: Set<string>; seenLiveStreamers: Set<string> }
			) => {
				observedSizes.push({
					uris: opts.seenUris.size,
					streamers: opts.seenLiveStreamers.size
				});
				for (const c of chunk) opts.seenUris.add(c.record);
				opts.seenLiveStreamers.add('did:plc:streamer');
				return Array.from({ length: 5 }, (_, i) => makeBlogItem(i));
			}
		);

		const load = atmospherePages({ provider: 'foryou' });
		const p1 = await load(undefined);
		await load(p1.cursor);
		await load(undefined);

		expect(observedSizes).toEqual([
			{ uris: 0, streamers: 0 },
			{ uris: 10, streamers: 1 },
			{ uris: 0, streamers: 0 }
		]);
	});

	it('waits for auth restoration before checking signedIn() on warm reloads', async () => {
		let settle!: () => void;
		mockSignedIn.mockReturnValue(false);
		mockWaitForAuth.mockImplementationOnce(
			() =>
				new Promise<void>((resolve) => {
					settle = () => {
						mockSignedIn.mockReturnValue(true);
						resolve();
					};
				})
		);
		mockFetchSkeleton.mockResolvedValueOnce({
			feed: [{ record: 'at://did:plc:a/site.standard.document/doc1' }],
			cursor: undefined
		});
		mockHydrateBatch.mockResolvedValueOnce([makeBlogItem(1)]);

		const load = atmospherePages({ provider: 'foryou' });
		const pending = load(undefined);
		settle();
		const page = await pending;

		expect(mockFetchSkeleton).toHaveBeenCalledTimes(1);
		expect(page.items).toHaveLength(1);
	});

	describe('seen items', () => {
		const doc = (n: number) => ({ record: `at://did:plc:a/site.standard.document/doc${n}` });
		const hydrateAll = () =>
			mockHydrateBatch.mockImplementation(async (chunk: { record: string }[]) =>
				chunk.map((entry) => makeBlogItem(Number(entry.record.split('/doc')[1])))
			);
		const numbers = (items: AtmosphereItem[]) => items.map((item) => Number(item.rkey.slice(3)));

		it('leaves out seen items from a new first page', async () => {
			for (const n of [0, 2, 4]) seen.add(doc(n).record);
			mockFetchSkeleton.mockResolvedValueOnce({
				feed: Array.from({ length: 10 }, (_, i) => doc(i)),
				cursor: 'next'
			});
			hydrateAll();
			const page = await atmospherePages({ provider: 'foryou' })(undefined);
			expect(numbers(page.items)).toEqual([1, 3, 5, 6, 7, 8, 9]);
			expect(mockFetchSkeleton).toHaveBeenCalledTimes(1);
		});

		it('reads on when most of a page was seen, at most two more pages', async () => {
			for (let i = 0; i < 100; i++) if (i % 10 !== 9) seen.add(doc(i).record);
			mockFetchSkeleton.mockImplementation(async ({ cursor }: { cursor?: string }) => {
				const start = Number(cursor ?? 0);
				return {
					feed: Array.from({ length: 10 }, (_, i) => doc(start + i)),
					cursor: String(start + 10)
				};
			});
			hydrateAll();
			const page = await atmospherePages({ provider: 'foryou' })(undefined);
			expect(mockFetchSkeleton).toHaveBeenCalledTimes(3);
			expect(numbers(page.items)).toEqual([9, 19, 29]);
		});

		it('shows nothing rather than repeats when everything was seen', async () => {
			for (let i = 0; i < 100; i++) seen.add(doc(i).record);
			mockFetchSkeleton.mockImplementation(async ({ cursor }: { cursor?: string }) => {
				const start = Number(cursor ?? 0);
				return {
					feed: Array.from({ length: 10 }, (_, i) => doc(start + i)),
					cursor: String(start + 10)
				};
			});
			hydrateAll();
			const page = await atmospherePages({ provider: 'foryou' })(undefined);
			expect(page.items).toEqual([]);
			expect(mockFetchSkeleton).toHaveBeenCalledTimes(3);
			expect(mockHydrateBatch).not.toHaveBeenCalled();
		});
	});
});
