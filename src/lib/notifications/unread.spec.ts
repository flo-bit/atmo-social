import { describe, expect, it, vi } from 'vitest';
import { onArrival, SAFETY, seenUpTo, whenReady } from './unread.js';

describe('seenUpTo', () => {
	const requestedAt = Date.parse('2026-12-01T12:00:00.000Z');

	it('stops short of the request, where the list may not be complete yet', () => {
		const seen = seenUpTo({ requestedAt, newestAt: requestedAt - 3600_000 });
		expect(seen.getTime()).toBe(requestedAt - SAFETY);
	});

	it('reaches the newest notification shown when that is later', () => {
		expect(seenUpTo({ requestedAt, newestAt: requestedAt - 2000 }).getTime()).toBe(
			requestedAt - 2000
		);
		// A service whose clock is ahead of this device's.
		expect(seenUpTo({ requestedAt, newestAt: requestedAt + 5000 }).getTime()).toBe(
			requestedAt + 5000
		);
	});

	it('works for an empty list', () => {
		expect(seenUpTo({ requestedAt, newestAt: undefined }).getTime()).toBe(requestedAt - SAFETY);
	});
});

describe('onArrival', () => {
	it('does nothing without unread notifications', () => {
		expect(onArrival(0, 0)).toBeNull();
		expect(onArrival(0, 900)).toBeNull();
	});

	it('loads near the top and offers further down', () => {
		expect(onArrival(2, 0)).toBe('load');
		expect(onArrival(2, 199)).toBe('load');
		expect(onArrival(2, 200)).toBe('offer');
		expect(onArrival(1, 4000)).toBe('offer');
	});
});

describe('whenReady', () => {
	it('resolves at once when ready', async () => {
		const ready = vi.fn(() => true);
		await whenReady(ready);
		expect(ready).toHaveBeenCalledTimes(1);
	});

	it('waits until ready', async () => {
		vi.useFakeTimers();
		try {
			let ready = false;
			let done = false;
			void whenReady(() => ready).then(() => (done = true));
			await vi.advanceTimersByTimeAsync(400);
			expect(done).toBe(false);
			ready = true;
			await vi.advanceTimersByTimeAsync(60);
			expect(done).toBe(true);
		} finally {
			vi.useRealTimers();
		}
	});

	it('goes on after the timeout', async () => {
		vi.useFakeTimers();
		try {
			let done = false;
			void whenReady(() => false, 1000).then(() => (done = true));
			await vi.advanceTimersByTimeAsync(900);
			expect(done).toBe(false);
			await vi.advanceTimersByTimeAsync(200);
			expect(done).toBe(true);
			expect(vi.getTimerCount()).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});
});
