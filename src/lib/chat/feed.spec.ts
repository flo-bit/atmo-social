import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api.js';
import { LogFeed, isRejection, type LogPage } from './feed.js';
import type { LogEvent } from './types.js';

const event = (rev: string) =>
	({ $type: 'chat.bsky.convo.defs#logCreateMessage', convoId: 'a', rev }) as LogEvent;
const feedOf = (...pages: (LogPage | Error)[]) => {
	const fetch = vi.fn(async (cursor?: string) => {
		void cursor;
		const next = pages.shift() ?? {};
		if (next instanceof Error) throw next;
		return next;
	});
	return { feed: new LogFeed(fetch), fetch };
};
const cursors = (fetch: ReturnType<typeof feedOf>['fetch']) => fetch.mock.calls.map((c) => c[0]);

describe('the place in the chat log', () => {
	it('asks where the log ends, applies nothing of that answer, then reads from there', async () => {
		const { feed, fetch } = feedOf(
			{ cursor: '05', logs: [event('04'), event('05')] },
			{ cursor: '07', logs: [event('07'), event('06')] }
		);
		expect(await feed.read()).toEqual({ events: [], gap: false });
		const read = await feed.read();
		expect(read.events.map((e) => e.rev)).toEqual(['06', '07']);
		expect(cursors(fetch)).toEqual([undefined, '05']);
		expect(feed.cursor).toBe('07');
	});

	it('one request per read, however much there is', async () => {
		const { feed, fetch } = feedOf(
			{ cursor: '01' },
			{ logs: [event('02')] },
			{ logs: [event('03')] }
		);
		await feed.read();
		await feed.read();
		expect(fetch).toHaveBeenCalledTimes(2);
	});

	it('S1: no cursor in the first answer is never turned into an empty one', async () => {
		const { feed, fetch } = feedOf({}, { cursor: '' }, { logs: [] }, { cursor: '09' }, {});
		for (let i = 0; i < 3; i++) {
			await feed.read();
			expect(feed.cursor).toBeUndefined();
		}
		// Every request so far went out without a cursor, not with an empty one.
		expect(cursors(fetch)).toEqual([undefined, undefined, undefined]);
		// Having been without a place, what is held may be behind.
		expect(await feed.read()).toEqual({ events: [], gap: true });
		expect(feed.cursor).toBe('09');
		await feed.read();
		expect(cursors(fetch).at(-1)).toBe('09');
	});

	it('S1: without a cursor the place is taken from the newest event, which is not applied', async () => {
		const { feed, fetch } = feedOf({ logs: [event('03'), event('08'), event('05')] }, {});
		expect((await feed.read()).events).toEqual([]);
		expect(feed.cursor).toBe('08');
		await feed.read();
		expect(cursors(fetch)).toEqual([undefined, '08']);
	});

	it('S1: failing that, the place is the newest revision of the conversations held', async () => {
		const { feed, fetch } = feedOf({}, { logs: [event('13')] });
		await feed.read('12');
		expect(feed.cursor).toBe('12');
		expect((await feed.read('12')).events.map((e) => e.rev)).toEqual(['13']);
		expect(cursors(fetch)).toEqual([undefined, '12']);
	});

	it('skips events it has seen and keeps its place when a page brings nothing new', async () => {
		const { feed } = feedOf({ cursor: '05' }, { cursor: '05', logs: [event('05'), event('04')] });
		await feed.read();
		expect((await feed.read()).events).toEqual([]);
		expect(feed.cursor).toBe('05');
	});

	it('S2: a refused cursor is dropped, a resync asked for, and reading goes on', async () => {
		const { feed, fetch } = feedOf(
			{ cursor: '05' },
			new ApiError('InvalidRequest', 'Bad cursor', 400),
			{ cursor: '20' },
			{ logs: [event('21')] }
		);
		await feed.read();
		// Not a failure: the poller does not back off.
		expect(await feed.read()).toEqual({ events: [], gap: true });
		expect(feed.cursor).toBeUndefined();
		await feed.read();
		expect((await feed.read()).events.map((e) => e.rev)).toEqual(['21']);
		expect(cursors(fetch)).toEqual([undefined, '05', undefined, '20']);
	});

	it('S2: refused again right away, it is a failure like any other, without a loop', async () => {
		const bad = () => new ApiError('InvalidRequest', 'Bad cursor', 400);
		const { feed } = feedOf({ cursor: '05' }, bad(), { cursor: '06' }, bad(), { cursor: '07' }, {});
		await feed.read();
		expect((await feed.read()).gap).toBe(true);
		await feed.read();
		await expect(feed.read()).rejects.toThrow('Bad cursor');
		// It still starts over, so the next attempt is not the same refused request.
		expect(feed.cursor).toBeUndefined();
		await feed.read();
		expect(feed.cursor).toBe('07');
		expect((await feed.read()).gap).toBe(false);
	});

	it('other failures keep the place: a lost connection, a server error, a rate limit, a login', async () => {
		for (const error of [
			new TypeError('Failed to fetch'),
			new ApiError('InternalServerError', undefined, 500),
			new ApiError('RateLimitExceeded', undefined, 429, 30_000),
			new ApiError('AuthRequired', undefined, 401)
		]) {
			const { feed } = feedOf({ cursor: '05' }, error);
			await feed.read();
			await expect(feed.read()).rejects.toBe(error);
			expect(feed.cursor).toBe('05');
			expect(isRejection(error)).toBe(false);
		}
	});
});
