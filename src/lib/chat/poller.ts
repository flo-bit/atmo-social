/**
 * Runs one task again and again: at the pace `delay` gives, not at all while it gives
 * `null` (a hidden tab, no connection, another tab doing the work), and more slowly after
 * each failure in a row. `kick` runs it now, which is also how it resumes.
 */
export type PollerOptions = {
	/** The longest wait between attempts after failures. */
	max?: number;
	/** Kicks closer than this to the last run wait for the rest of it. */
	minGap?: number;
	/** The longest a server may ask to be left alone. */
	maxHold?: number;
};

/** How long a failed request asks to be left alone, in milliseconds. */
export const retryAfterOf = (error: unknown): number | undefined => {
	const value = (error as { retryAfter?: unknown } | null)?.retryAfter;
	return typeof value === 'number' && value > 0 ? value : undefined;
};

/** `Retry-After` (seconds or a date) or `RateLimit-Reset` (epoch seconds) as milliseconds from now. */
export function parseRetryAfter(
	headers: { get(name: string): string | null } | undefined,
	now = Date.now()
): number | undefined {
	const after = headers?.get('retry-after');
	if (after) {
		const seconds = Number(after);
		if (Number.isFinite(seconds)) return seconds > 0 ? seconds * 1000 : undefined;
		const date = Date.parse(after);
		if (!Number.isNaN(date) && date > now) return date - now;
	}
	const reset = Number(headers?.get('ratelimit-reset'));
	if (Number.isFinite(reset) && reset > 0) {
		// Either a moment (epoch seconds) or a number of seconds from now.
		const ms = reset > 1e9 ? reset * 1000 - now : reset * 1000;
		if (ms > 0) return ms;
	}
}

export class Poller {
	#run: () => Promise<unknown>;
	#delay: () => number | null;
	#max: number;
	#minGap: number;
	#maxHold: number;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#running = false;
	#again = false;
	#stopped = true;
	#last = -Infinity;
	/** Not before this moment: the server asked for quiet. */
	#hold = 0;
	failures = 0;

	constructor(
		run: () => Promise<unknown>,
		delay: () => number | null,
		options: PollerOptions | number = {}
	) {
		const {
			max = 60_000,
			minGap = 0,
			maxHold = 600_000
		} = typeof options === 'number' ? { max: options } : options;
		this.#run = run;
		this.#delay = delay;
		this.#max = max;
		this.#minGap = minGap;
		this.#maxHold = maxHold;
	}

	get running() {
		return !this.#stopped;
	}

	start() {
		if (!this.#stopped) return;
		this.#stopped = false;
		this.kick();
	}

	stop() {
		this.#stopped = true;
		this.#again = false;
		this.failures = 0;
		this.#hold = 0;
		clearTimeout(this.#timer);
		this.#timer = undefined;
	}

	/**
	 * Run now. During a run, once more right after it. `now` skips the short gap kept between
	 * runs, never a wait the server asked for.
	 */
	kick(now = false) {
		if (this.#stopped) return;
		if (this.#running) return void (this.#again = true);
		// Not sooner than the server allows, nor in a burst (every window focus kicks).
		const gap = now ? 0 : this.#last + this.#minGap - Date.now();
		const wait = Math.max(this.#hold - Date.now(), gap);
		if (wait > 0) {
			// A wait already under way that ends sooner stays.
			if (this.#timer !== undefined && this.#due <= Date.now() + wait) return;
			return this.#schedule(wait);
		}
		clearTimeout(this.#timer);
		this.#timer = undefined;
		void this.#tick();
	}

	#due = 0;
	#schedule(wait: number) {
		clearTimeout(this.#timer);
		this.#due = Date.now() + wait;
		this.#timer = setTimeout(() => {
			this.#timer = undefined;
			void this.#tick();
		}, wait);
	}

	async #tick() {
		if (this.#stopped || this.#running || this.#delay() === null) return;
		this.#running = true;
		let asked: number | undefined;
		try {
			await this.#run();
			this.failures = 0;
		} catch (error) {
			this.failures++;
			asked = retryAfterOf(error);
		}
		this.#running = false;
		this.#last = Date.now();
		if (this.#stopped) return;
		const again = this.#again && !this.failures;
		this.#again = false;
		const base = this.#delay();
		if (base === null) return;
		let wait = this.failures ? Math.min(base * 2 ** this.failures, this.#max) : base;
		if (again) wait = this.#minGap;
		if (asked !== undefined) {
			wait = Math.max(wait, Math.min(asked, this.#maxHold));
			this.#hold = Date.now() + wait;
		}
		this.#schedule(wait);
	}
}
