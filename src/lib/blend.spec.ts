import { describe, expect, it } from 'vitest';
import { Blender, levels, newWeight, percents, shares, type BlendSource } from './blend.js';

/** A source of numbered items, a few to a page. */
function source(
	name: string,
	count: number,
	weight: number,
	log: string[] = [],
	per = 10
): BlendSource<string> {
	return {
		weight,
		fetch: async (cursor) => {
			log.push(name);
			const start = Number(cursor ?? 0);
			const end = Math.min(start + per, count);
			return {
				items: Array.from({ length: end - start }, (_, i) => `${name}${start + i}`),
				cursor: end < count ? String(end) : undefined
			};
		}
	};
}
const blend = (sources: BlendSource<string>[]) => new Blender(sources, (item) => item);
const names = (items: { item: string }[]) => items.map(({ item }) => item[0]).join('');

describe('shares', () => {
	it('is each weight over the sum', () => {
		expect(shares([3, 1])).toEqual([0.75, 0.25]);
		expect(shares([2, 2, 4])).toEqual([0.25, 0.25, 0.5]);
	});

	it('rounds to percentages that add up to 100', () => {
		expect(percents([1, 1, 1])).toEqual([34, 33, 33]);
		expect(percents([3, 1])).toEqual([75, 25]);
	});

	it('gives a new source an equal share', () => {
		const weights = [60, 30, 10];
		const next = shares([...weights, newWeight(weights)]);
		expect(next[3]).toBeCloseTo(0.25);
		expect(next[0] / next[1]).toBeCloseTo(2);
	});
});

describe('levels', () => {
	it('starts sources without a weight in the middle', () => {
		expect(levels([undefined, undefined])).toEqual([5, 5]);
	});

	it('keeps weights that are on the scale', () => {
		expect(levels([10, 2.5, 1])).toEqual([10, 2.5, 1]);
	});

	it('brings others onto it, keeping proportions where it can', () => {
		expect(levels([80, 20])).toEqual([10, 2.5]);
		expect(levels([99, 0.5])).toEqual([10, 1]);
		expect(levels([6.75, 3.33])).toEqual([6.8, 3.3]);
	});
});

describe('Blender', () => {
	it('spreads sources evenly by weight, each in its own order', async () => {
		const { items } = await blend([source('a', 100, 3), source('b', 100, 1)]).page(8);
		expect(names(items)).toBe('aabaaaba');
		expect(items.filter(({ source }) => source === 0).map(({ item }) => item)).toEqual(
			['a0', 'a1', 'a2', 'a3', 'a4', 'a5'].slice(0, 6)
		);
	});

	it('keeps to the shares over many pages', async () => {
		const mix = blend([source('a', 1000, 70), source('b', 1000, 20), source('c', 1000, 10)]);
		const all = [...(await mix.page(50)).items, ...(await mix.page(50)).items];
		const count = (name: string) => all.filter(({ item }) => item[0] === name).length;
		expect([count('a'), count('b'), count('c')]).toEqual([70, 20, 10]);
	});

	it('asks every source once to begin with, then only those that have run out', async () => {
		const log: string[] = [];
		const mix = blend([source('a', 100, 9, log), source('b', 100, 1, log)]);
		await mix.page(30);
		// 27 of a, 3 of b: a needed three pages, b one.
		expect(log.filter((name) => name === 'a')).toHaveLength(3);
		expect(log.filter((name) => name === 'b')).toHaveLength(1);
	});

	it('shows an item several sources have once, from the first to reach it', async () => {
		const same = (weight: number): BlendSource<string> => ({
			weight,
			fetch: async () => ({ items: ['x', 'y', 'z'] })
		});
		const { items, done } = await blend([same(1), same(1)]).page();
		expect(items.map(({ item }) => item)).toEqual(['x', 'y', 'z']);
		expect(items[0].source).toBe(0);
		expect(done).toBe(true);
	});

	it('goes on with the rest when a source ends or fails', async () => {
		const broken: BlendSource<string> = {
			weight: 1,
			fetch: async () => {
				throw new Error('down');
			}
		};
		const mix = blend([source('a', 2, 1), source('b', 100, 1), broken]);
		const first = await mix.page(8);
		expect(names(first.items)).toBe('ababbbbb');
		expect(first.done).toBe(false);
	});

	it('fails when nothing could be reached', async () => {
		const broken: BlendSource<string> = { weight: 1, fetch: () => Promise.reject(new Error()) };
		await expect(blend([broken, broken]).page()).rejects.toThrow(/could not be loaded/);
	});

	it('ends when every source has', async () => {
		const mix = blend([source('a', 3, 1), source('b', 2, 1)]);
		const { items, done } = await mix.page();
		expect(items).toHaveLength(5);
		expect(done).toBe(true);
	});

	it('does not wait forever for a source whose pages are empty', async () => {
		let asked = 0;
		const empty: BlendSource<string> = {
			weight: 1,
			fetch: async () => ({ items: (asked++, []), cursor: String(asked) })
		};
		const { items, done } = await blend([empty, source('a', 5, 1)]).page();
		expect(items).toHaveLength(5);
		expect(asked).toBe(3);
		expect(done).toBe(false);
	});

	it('throws a required source error without ending it, and goes on after a retry', async () => {
		let fail = false;
		const inner = source('a', 100, 5, [], 10);
		const required: BlendSource<string> = {
			weight: 5,
			required: true,
			fetch: (cursor) => (fail ? Promise.reject(new Error('down')) : inner.fetch(cursor))
		};
		const mix = blend([required, source('b', 100, 1)]);
		const first = await mix.page(12);
		fail = true;
		await expect(mix.page(12)).rejects.toThrow('down');
		fail = false;
		const second = await mix.page(12);
		expect(second.done).toBe(false);
		const as = [...first.items, ...second.items].filter(({ source }) => source === 0);
		// Nothing skipped and nothing twice, from where it stopped.
		expect(as.map(({ item }) => item)).toEqual(as.map((_, i) => `a${i}`));
	});

	it('skips a source that has nothing yet and asks it again at the same cursor', async () => {
		const asked: (string | undefined)[] = [];
		let ready = false;
		const slow: BlendSource<string> = {
			weight: 1,
			fetch: async (cursor) => {
				asked.push(cursor);
				return ready ? { items: ['s0'], cursor: '1' } : { items: [], cursor, later: true };
			}
		};
		const mix = blend([source('a', 100, 5), slow]);
		expect(names((await mix.page(6)).items)).toBe('aaaaaa');
		ready = true;
		expect(names((await mix.page(6)).items)).toContain('s');
		expect(asked.slice(0, 2)).toEqual([undefined, undefined]);
	});
});
