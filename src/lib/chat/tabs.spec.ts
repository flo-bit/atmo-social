import { describe, expect, it, vi } from 'vitest';
import { PACE_TTL, Tabs, sharedPace, type TabMessage } from './tabs.js';

/** Web Locks, as far as they are used: one holder per name, the rest queue. */
function fakeLocks() {
	const queues = new Map<string, (() => void)[]>();
	const held = new Set<string>();
	const next = (name: string) => queues.get(name)?.shift()?.();
	return {
		request: ((name: string, options: { signal?: AbortSignal }, run: () => unknown) =>
			new Promise<unknown>((resolve, reject) => {
				const start = () => {
					if (options.signal?.aborted) return next(name);
					held.add(name);
					void Promise.resolve(run()).then((value) => {
						held.delete(name);
						resolve(value);
						next(name);
					});
				};
				options.signal?.addEventListener('abort', () => reject(new Error('aborted')));
				if (held.has(name)) queues.set(name, [...(queues.get(name) ?? []), start]);
				else start();
			})) as unknown as LockManager['request']
	};
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('one tab reads the chat log', () => {
	it('only one of several showing tabs leads; the next takes over when it hides', async () => {
		const locks = fakeLocks();
		const led: string[] = [];
		const a = new Tabs(
			() => led.push('a'),
			() => {},
			locks
		);
		const b = new Tabs(
			() => led.push('b'),
			() => {},
			locks
		);
		a.join('chat:me');
		b.join('chat:me');
		a.want(true);
		b.want(true);
		await settle();
		expect([a.leading, b.leading]).toEqual([true, false]);
		a.want(false);
		await settle();
		expect([a.leading, b.leading]).toEqual([false, true]);
		expect(led).toEqual(['a', 'b']);
		// A tab that stops wanting before its turn never leads.
		a.want(true);
		a.want(false);
		b.want(false);
		await settle();
		expect([a.leading, b.leading]).toEqual([false, false]);
		a.leave();
		b.leave();
	});

	it('accounts do not share a leader', async () => {
		const locks = fakeLocks();
		const a = new Tabs(
			() => {},
			() => {},
			locks
		);
		const b = new Tabs(
			() => {},
			() => {},
			locks
		);
		a.join('chat:me');
		b.join('chat:other');
		a.want(true);
		b.want(true);
		await settle();
		expect([a.leading, b.leading]).toEqual([true, true]);
		a.leave();
		b.leave();
	});

	it('what the leader reads reaches the other tabs, and their pace reaches it', async () => {
		const locks = fakeLocks();
		const got: TabMessage[] = [];
		const kicked = vi.fn();
		const a = new Tabs(() => {}, kicked, locks);
		const b = new Tabs(
			() => {},
			(m) => got.push(m),
			locks
		);
		a.join('chat:me');
		b.join('chat:me');
		a.post({ t: 'events', events: [{ rev: '1' }], cursor: '1' });
		b.post({ t: 'pace', id: b.id, ms: 4000 });
		b.post({ t: 'pace', id: b.id, ms: 4000 });
		await settle();
		expect(got).toEqual([{ t: 'events', events: [{ rev: '1' }], cursor: '1' }]);
		// The leader on the list (30 s) follows the tab with a conversation open (4 s).
		expect(a.pace(30_000)).toBe(4000);
		// Told once: a repeated wish only keeps itself alive.
		expect(kicked).toHaveBeenCalledTimes(1);
		b.post({ t: 'pace', id: b.id, ms: null });
		await settle();
		expect(a.pace(30_000)).toBe(30_000);
		a.leave();
		b.leave();
	});

	it('without Web Locks every showing tab reads for itself, and a hidden one does not', () => {
		const led = vi.fn();
		const tab = new Tabs(led, () => {}, null);
		expect(tab.shared).toBe(false);
		tab.join('chat:me');
		tab.want(true);
		expect(tab.leading).toBe(true);
		expect(led).toHaveBeenCalledTimes(1);
		tab.want(false);
		expect(tab.leading).toBe(false);
	});

	it('takes the quickest recent wish, and forgets a tab that went away without saying', () => {
		expect(sharedPace(30_000, [{ ms: 4000, at: 1000 }], 2000)).toBe(4000);
		expect(sharedPace(4000, [{ ms: 30_000, at: 1000 }], 2000)).toBe(4000);
		expect(sharedPace(30_000, [{ ms: 4000, at: 1000 }], 1000 + PACE_TTL)).toBe(30_000);
		expect(sharedPace(null, [], 0)).toBeNull();
	});
});
