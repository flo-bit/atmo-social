import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Poller, parseRetryAfter } from './poller.js';

describe('poller', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('runs at once, then at the pace given, following changes of pace', async () => {
		let pace: number | null = 1000;
		const run = vi.fn().mockResolvedValue(undefined);
		const poller = new Poller(run, () => pace);
		poller.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(2000);
		expect(run).toHaveBeenCalledTimes(3);
		pace = 10_000;
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(4);
		await vi.advanceTimersByTimeAsync(9000);
		expect(run).toHaveBeenCalledTimes(4);
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(5);
	});

	it('pauses while hidden or offline and resumes at once when kicked', async () => {
		let pace: number | null = 1000;
		const run = vi.fn().mockResolvedValue(undefined);
		const poller = new Poller(run, () => pace);
		poller.start();
		await vi.advanceTimersByTimeAsync(0);
		pace = null;
		await vi.advanceTimersByTimeAsync(60_000);
		expect(run).toHaveBeenCalledTimes(1);
		pace = 1000;
		poller.kick();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(3);
	});

	it('backs off after failures, up to a ceiling, and recovers on success', async () => {
		let fail = true;
		const run = vi.fn(() => (fail ? Promise.reject(new Error('down')) : Promise.resolve()));
		const poller = new Poller(run, () => 1000, 5000);
		poller.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1999);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1); // 2s
		expect(run).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(4000); // 4s
		expect(run).toHaveBeenCalledTimes(3);
		await vi.advanceTimersByTimeAsync(5000); // capped
		expect(run).toHaveBeenCalledTimes(4);
		fail = false;
		await vi.advanceTimersByTimeAsync(5000);
		expect(run).toHaveBeenCalledTimes(5);
		expect(poller.failures).toBe(0);
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledTimes(6);
	});

	it('never overlaps runs: a kick during one runs once more after it', async () => {
		let release!: () => void;
		const run = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
		const poller = new Poller(run, () => 1000);
		poller.start();
		poller.kick();
		poller.kick();
		expect(run).toHaveBeenCalledTimes(1);
		release();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('S3: a rate limit is waited out for as long as the server asks, kicks included', async () => {
		let limited = true;
		const run = vi.fn(() =>
			limited
				? Promise.reject(Object.assign(new Error('429'), { retryAfter: 45_000 }))
				: Promise.resolve()
		);
		const poller = new Poller(run, () => 4000);
		poller.start();
		await vi.advanceTimersByTimeAsync(0);
		limited = false;
		// Focus, a reconnect, another tab: nothing gets through early.
		poller.kick();
		await vi.advanceTimersByTimeAsync(20_000);
		poller.kick();
		await vi.advanceTimersByTimeAsync(24_999);
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(run).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(4000);
		expect(run).toHaveBeenCalledTimes(3);
	});

	it('S3: does not wait for ever on an absurd Retry-After', async () => {
		const run = vi
			.fn()
			.mockRejectedValueOnce(Object.assign(new Error('429'), { retryAfter: 86_400_000 }))
			.mockResolvedValue(undefined);
		const poller = new Poller(run, () => 4000, { maxHold: 600_000 });
		poller.start();
		await vi.advanceTimersByTimeAsync(600_000);
		expect(run).toHaveBeenCalledTimes(2);
	});

	it('N6: kicks in a burst (every window focus) run once, after a short gap', async () => {
		const run = vi.fn().mockResolvedValue(undefined);
		const poller = new Poller(run, () => 60_000, { minGap: 2000 });
		poller.start();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 5; i++) {
			poller.kick();
			await vi.advanceTimersByTimeAsync(100);
		}
		expect(run).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1500);
		expect(run).toHaveBeenCalledTimes(2);
		// After a quiet while a kick runs at once.
		await vi.advanceTimersByTimeAsync(5000);
		poller.kick();
		await vi.advanceTimersByTimeAsync(0);
		expect(run).toHaveBeenCalledTimes(3);
	});

	it('reads Retry-After as seconds or a date, and RateLimit-Reset as a moment', () => {
		const headers = (values: Record<string, string>) => ({
			get: (name: string) => values[name] ?? null
		});
		const now = Date.parse('2026-12-03T10:00:00Z');
		expect(parseRetryAfter(headers({ 'retry-after': '30' }), now)).toBe(30_000);
		expect(parseRetryAfter(headers({ 'retry-after': 'Thu, 03 Dec 2026 10:01:00 GMT' }), now)).toBe(
			60_000
		);
		expect(parseRetryAfter(headers({ 'ratelimit-reset': String(now / 1000 + 12) }), now)).toBe(
			12_000
		);
		expect(parseRetryAfter(headers({}), now)).toBeUndefined();
		expect(parseRetryAfter(headers({ 'retry-after': '0' }), now)).toBeUndefined();
	});

	it('stops', async () => {
		const run = vi.fn().mockResolvedValue(undefined);
		const poller = new Poller(run, () => 1000);
		poller.start();
		await vi.advanceTimersByTimeAsync(0);
		poller.stop();
		poller.kick();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(run).toHaveBeenCalledTimes(1);
	});
});
