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
export class LogFeed {
	cursor: string | undefined;
	#fetch: (cursor?: string) => Promise<LogPage>;
	/** The log was asked for its end and gave none. */
	#blind = false;
	#rejections = 0;

	constructor(fetch: (cursor?: string) => Promise<LogPage>) {
		this.#fetch = fetch;
	}

	reset() {
		this.cursor = undefined;
		this.#blind = false;
		this.#rejections = 0;
	}

	/**
	 * `seed` is a revision known to lie behind everything held (the newest of the loaded
	 * conversations); it serves as the place when the log does not name one.
	 */
	async read(seed?: string): Promise<LogRead> {
		const cursor = this.cursor;
		if (!cursor) {
			const page = await this.#fetch();
			const gap = this.#blind;
			this.cursor = page.cursor || newest(page.logs) || seed || undefined;
			this.#blind = !this.cursor;
			return { events: [], gap };
		}
		let page: LogPage;
		try {
			page = await this.#fetch(cursor);
		} catch (error) {
			if (!isRejection(error)) throw error;
			// The cursor was refused or has expired: find the end of the log again.
			this.cursor = undefined;
			// Refused twice in a row, it is not the cursor's age; slow down like any failure.
			if (this.#rejections++) throw error;
			return { events: [], gap: true };
		}
		this.#rejections = 0;
		const events = (page.logs ?? [])
			.filter((event) => typeof event.rev === 'string' && event.rev > cursor)
			.sort((a, b) => (a.rev < b.rev ? -1 : a.rev > b.rev ? 1 : 0));
		if (events.length) this.cursor = events[events.length - 1].rev;
		return { events, gap: false };
	}
}
