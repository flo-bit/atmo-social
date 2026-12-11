import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '#lib/api.js';

const { mockGet, mockSignedIn, mockWaitForAuth, mockRequestAccount, mockSettings, mockSession } =
	vi.hoisted(() => ({
		mockGet: vi.fn(),
		mockSignedIn: vi.fn(() => true),
		mockWaitForAuth: vi.fn(() => Promise.resolve()),
		mockRequestAccount: vi.fn<() => string | null>(() => 'did:plc:viewer'),
		mockSettings: { appsOff: [] as string[] },
		mockSession: { did: 'did:plc:viewer' as string | null }
	}));

vi.mock('#lib/api.js', async (importOriginal) => {
	const actual = await importOriginal<typeof import('#lib/api.js')>();
	return {
		...actual,
		get: mockGet,
		signedIn: mockSignedIn,
		waitForAuth: mockWaitForAuth,
		requestAccount: mockRequestAccount
	};
});

vi.mock('#lib/state/ui.svelte.js', () => ({ settings: mockSettings }));
vi.mock('#lib/state/session.svelte.js', () => ({ session: mockSession }));

import {
	atmosphereSourceKey,
	enabledAtmosphereKinds,
	fetchForYouSkeleton,
	forYouCooldownUntil,
	MIN_GAP,
	REQUEST_TIMEOUT,
	resetForYouCooldown
} from './foryou.js';
import { ATMOSPHERE_COLLECTIONS, FOR_YOU_PROXY } from './types.js';

describe('foryou client and kind filtering', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mockSettings.appsOff = [];
		mockSession.did = 'did:plc:viewer';
		mockSignedIn.mockReturnValue(true);
		mockWaitForAuth.mockResolvedValue(undefined);
		mockRequestAccount.mockReturnValue('did:plc:viewer');
		resetForYouCooldown();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('filters enabledAtmosphereKinds by settings.appsOff and optional subset', () => {
		expect(enabledAtmosphereKinds()).toEqual([
			'blog',
			'event',
			'grain',
			'livestream',
			'review',
			'repo'
		]);

		mockSettings.appsOff = ['grain', 'streamplace', 'watch', 'tangled'];
		expect(enabledAtmosphereKinds()).toEqual(['blog', 'event']);
		expect(enabledAtmosphereKinds(['event', 'grain', 'event'])).toEqual(['event']);
		expect(enabledAtmosphereKinds([])).toEqual([]);
	});

	it('changes atmosphereSourceKey when enabled apps, subset, or account changes', () => {
		const base = atmosphereSourceKey({ provider: 'foryou' });
		expect(base).toBe('atmo:foryou:blog,event,grain,livestream,review,repo:did:plc:viewer');

		mockSettings.appsOff = ['blog'];
		const noBlog = atmosphereSourceKey({ provider: 'foryou' });
		expect(noBlog).not.toBe(base);
		expect(noBlog).toBe('atmo:foryou:event,grain,livestream,review,repo:did:plc:viewer');

		const subset = atmosphereSourceKey({ provider: 'foryou', kinds: ['grain', 'event'] });
		expect(subset).toBe('atmo:foryou:event,grain:did:plc:viewer');

		mockSession.did = 'did:plc:other';
		const switched = atmosphereSourceKey({ provider: 'foryou' });
		expect(switched).toBe('atmo:foryou:event,grain,livestream,review,repo:did:plc:other');
	});

	it('returns empty without calling the network when signed out or kinds is empty', async () => {
		mockSignedIn.mockReturnValue(false);
		expect(await fetchForYouSkeleton({ kinds: ['blog'] })).toEqual({
			feed: [],
			cursor: undefined
		});
		expect(mockGet).not.toHaveBeenCalled();

		mockSignedIn.mockReturnValue(true);
		expect(await fetchForYouSkeleton({ kinds: [] })).toEqual({ feed: [], cursor: undefined });
		expect(mockGet).not.toHaveBeenCalled();
	});

	it('queries club.foryou.feed.getFeedSkeleton via FOR_YOU_PROXY and validates shape defensively', async () => {
		mockGet.mockResolvedValueOnce({
			feed: [
				{ record: 'at://did:plc:a/site.standard.document/1', feedContext: 'ctx-1' },
				{ record: 123 },
				null,
				{ record: '' },
				{ record: 'at://did:plc:b/social.grain.gallery/2', feedContext: 42 }
			],
			cursor: 'cursor-2'
		});

		const page = await fetchForYouSkeleton({
			kinds: ['blog', 'grain'],
			limit: 25,
			cursor: 'cursor-1'
		});

		expect(mockGet).toHaveBeenCalledWith(
			'club.foryou.feed.getFeedSkeleton',
			{
				nsid: `${ATMOSPHERE_COLLECTIONS.blog},${ATMOSPHERE_COLLECTIONS.grain}`,
				limit: 25,
				cursor: 'cursor-1'
			},
			{ proxy: FOR_YOU_PROXY, signal: expect.any(AbortSignal) }
		);
		expect(page).toEqual({
			feed: [
				{ record: 'at://did:plc:a/site.standard.document/1', feedContext: 'ctx-1' },
				{ record: 'at://did:plc:b/social.grain.gallery/2' }
			],
			cursor: 'cursor-2'
		});
	});

	it('only requests the documented Popfeed and legacy Tangled collections', async () => {
		mockGet.mockResolvedValueOnce({ feed: [] });
		await fetchForYouSkeleton({ kinds: ['review', 'repo'] });
		expect(mockGet.mock.calls[0][1].nsid).toBe('social.popfeed.feed.review,sh.tangled.repo');
	});

	it('records a cooldown on 429 and skips requests until it expires', async () => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date('2026-06-01T12:00:00.000Z'));

		mockGet.mockRejectedValueOnce(new ApiError('RateLimitExceeded', 'Slow down', 429, 15_000));
		await expect(fetchForYouSkeleton({ kinds: ['blog'] })).rejects.toMatchObject({ status: 429 });
		expect(forYouCooldownUntil()).toBe(Date.now() + 15_000);

		// During cooldown, no network request is made.
		mockGet.mockClear();
		expect(await fetchForYouSkeleton({ kinds: ['blog'] })).toEqual({
			feed: [],
			cursor: undefined
		});
		expect(mockGet).not.toHaveBeenCalled();

		// Once cooldown passes, requests resume.
		vi.advanceTimersByTime(15_001);
		mockGet.mockResolvedValueOnce({
			feed: [{ record: 'at://did:plc:a/site.standard.document/9' }]
		});
		const resumed = await fetchForYouSkeleton({ kinds: ['blog'] });
		expect(mockGet).toHaveBeenCalledTimes(1);
		expect(resumed.feed).toHaveLength(1);
	});

	it('keeps at least a second between requests', async () => {
		vi.useFakeTimers();
		const sent: number[] = [];
		mockGet.mockImplementation(async () => {
			sent.push(Date.now());
			return { feed: [] };
		});
		const calls = [1, 2, 3].map(() => fetchForYouSkeleton({ kinds: ['blog'] }));
		await vi.advanceTimersByTimeAsync(2 * MIN_GAP);
		await Promise.all(calls);
		expect(sent).toHaveLength(3);
		expect(sent[1] - sent[0]).toBeGreaterThanOrEqual(MIN_GAP);
		expect(sent[2] - sent[1]).toBeGreaterThanOrEqual(MIN_GAP);

		// After a pause the next one goes at once.
		await vi.advanceTimersByTimeAsync(5000);
		const before = Date.now();
		await fetchForYouSkeleton({ kinds: ['blog'] });
		expect(sent[3]).toBe(before);
	});

	it('skips cancelled waiters without delaying the next live request', async () => {
		vi.useFakeTimers();
		mockGet.mockResolvedValue({ feed: [] });
		await fetchForYouSkeleton({ kinds: ['blog'] });
		const obsolete = new AbortController();
		const queued = fetchForYouSkeleton({ kinds: ['event'], signal: obsolete.signal });
		const rejected = expect(queued).rejects.toMatchObject({ name: 'AbortError' });
		const wanted = fetchForYouSkeleton({ kinds: ['grain'] });
		await vi.advanceTimersByTimeAsync(MIN_GAP - 1);
		obsolete.abort();
		await rejected;
		expect(mockGet).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(mockGet).toHaveBeenCalledTimes(2);
		expect(mockGet.mock.calls[1][1].nsid).toBe(ATMOSPHERE_COLLECTIONS.grain);
		await wanted;
	});

	it('aborts the actual request and skips calls cancelled before auth settles', async () => {
		const controller = new AbortController();
		const signal = controller.signal;
		mockGet.mockImplementationOnce(
			(_nsid, _params, options) =>
				new Promise((_, reject) => {
					options.signal.addEventListener('abort', () => reject(options.signal.reason));
				})
		);
		const call = fetchForYouSkeleton({ kinds: ['blog'], signal });
		await vi.waitFor(() => expect(mockGet).toHaveBeenCalledOnce());
		controller.abort();
		await expect(call).rejects.toMatchObject({ name: 'AbortError' });
		await expect(fetchForYouSkeleton({ kinds: ['blog'], signal })).rejects.toMatchObject({
			name: 'AbortError'
		});
		expect(mockGet).toHaveBeenCalledOnce();
	});

	it('gives up on a request that hangs', async () => {
		vi.useFakeTimers();
		mockGet.mockImplementation(
			(_nsid: string, _params: unknown, { signal }: { signal: AbortSignal }) =>
				new Promise((_, reject) =>
					signal.addEventListener('abort', () => reject(signal.reason), { once: true })
				)
		);
		const call = fetchForYouSkeleton({ kinds: ['blog'] });
		const outcome = expect(call).rejects.toThrow();
		await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT);
		await outcome;
	});
});
