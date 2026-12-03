import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Poller } from './poller.js';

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
