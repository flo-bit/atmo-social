/**
 * Runs one task again and again: at the pace `delay` gives, not at all while it gives
 * `null` (a hidden tab, no connection), and more slowly after each failure in a row.
 * `kick` runs it now, which is also how it resumes.
 */
export class Poller {
	#run: () => Promise<unknown>;
	#delay: () => number | null;
	#max: number;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#running = false;
	#again = false;
	#stopped = true;
	failures = 0;

	constructor(run: () => Promise<unknown>, delay: () => number | null, max = 60_000) {
		this.#run = run;
		this.#delay = delay;
		this.#max = max;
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
		clearTimeout(this.#timer);
		this.#timer = undefined;
	}

	/** Run now. During a run, once more right after it. */
	kick() {
		if (this.#stopped) return;
		clearTimeout(this.#timer);
		this.#timer = undefined;
		if (this.#running) this.#again = true;
		else void this.#tick();
	}

	async #tick() {
		if (this.#stopped || this.#delay() === null) return;
		this.#running = true;
		try {
			await this.#run();
			this.failures = 0;
		} catch {
			this.failures++;
		}
		this.#running = false;
		if (this.#stopped) return;
		if (this.#again && !this.failures) {
			this.#again = false;
			return void this.#tick();
		}
		this.#again = false;
		const base = this.#delay();
		if (base === null) return;
		const wait = this.failures ? Math.min(base * 2 ** this.failures, this.#max) : base;
		this.#timer = setTimeout(() => void this.#tick(), wait);
	}
}
