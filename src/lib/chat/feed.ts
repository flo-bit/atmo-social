import type { LogEvent } from './types.js';

export type LogPage = { cursor?: string; logs?: LogEvent[] };
export type LogRead = {
	/** New events, oldest first. */
	events: LogEvent[];
	/**
	 * Events may have been missed: the place in the log was lost and found again. What is
	 * held should be read afresh.
	 */
	gap: boolean;
};

/**
 * A refusal of the request itself, as opposed to the account (401, 403), the pace (429) or
 * the moment (408): with a cursor in it, the cursor is what was refused.
 */
export const isRejection = (error: unknown) => {
	const status = (error as { status?: unknown } | null)?.status;
	return (
		typeof status === 'number' &&
		status >= 400 &&
		status < 500 &&
		![401, 403, 408, 429].includes(status)
	);
};

const newest = (logs: LogEvent[] | undefined) =>
	(logs ?? []).reduce<string | undefined>(
		(max, event) =>
			typeof event.rev === 'string' && (max === undefined || event.rev > max) ? event.rev : max,
		undefined
	);

/**
 * The place in `chat.bsky.convo.getLog`. Each `read` is one request.
 *
 * Without a place, the log is asked where it ends, and nothing of that answer is applied.
 * A missing or empty cursor is never kept or sent: the place is then taken from the newest
 * event seen, or asked for again next time.
 */
/** How much slower to read after this many refusals in a row: twice, four times, … */
export const slowdown = (pace: number, rejections: number, max = 600_000) =>
	rejections ? Math.max(pace, Math.min(pace * 2 ** rejections, max)) : pace;

export class LogFeed {
	cursor: string | undefined;
	#fetch: (cursor?: string) => Promise<LogPage>;
	/** The log was asked for its end and gave none. */
	#blind = false;
	/**
	 * Cursors refused in a row, with no accepted one in between. Above zero the place is being
	 * found again after a refusal; the reader slows down by it (`slowdown`).
	 */
	rejections = 0;

	constructor(fetch: (cursor?: string) => Promise<LogPage>) {
		this.#fetch = fetch;
	}

	reset() {
		this.cursor = undefined;
		this.#blind = false;
		this.rejections = 0;
	}

	/**
	 * `seed` is a revision known to lie behind everything held (the newest of the loaded
	 * conversations); it serves as the place when the log does not name one.
	 */
	async read(seed?: string): Promise<LogRead> {
		const cursor = this.cursor;
		if (!cursor) return { events: [], gap: await this.#seek(seed) };
		let page: LogPage;
		try {
			page = await this.#fetch(cursor);
		} catch (error) {
			if (!isRejection(error)) throw error;
			// The cursor was refused or has expired.
			this.cursor = undefined;
			// Refused again, it is not the cursor's age. Nothing more is read afresh for it, and
			// each further refusal slows the reading down; the place is found again next time.
			if (this.rejections++) return { events: [], gap: false };
			// The first time, the end of the log is found again at once, and then what is held
			// is read afresh: in that order, so that nothing falls between the two.
			await this.#seek(seed).catch(() => {});
			return { events: [], gap: true };
		}
		// An accepted cursor ends it; asking where the log ends in between did not. After
		// several refusals the place was found late, and what is held may be behind.
		const gap = this.rejections > 1;
		this.rejections = 0;
		const events = (page.logs ?? [])
			.filter((event) => typeof event.rev === 'string' && event.rev > cursor)
			.sort((a, b) => (a.rev < b.rev ? -1 : a.rev > b.rev ? 1 : 0));
		if (events.length) this.cursor = events[events.length - 1].rev;
		return { events, gap };
	}

	/** Ask where the log ends. True when it had not said before, so things may be behind. */
	async #seek(seed?: string) {
		const page = await this.#fetch();
		const gap = this.#blind;
		this.cursor = page.cursor || newest(page.logs) || seed || undefined;
		this.#blind = !this.cursor;
		return gap;
	}
}
