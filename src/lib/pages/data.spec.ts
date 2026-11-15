import { describe, expect, it } from 'vitest';
import { countBy, dayOf, sum, top } from './data.js';

const at = (iso: string, likes = 0) => ({ at: iso, likes });

describe('counting for pages', () => {
	it('names days in local time', () => {
		expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
	});

	it('counts by day and by month, skipping what has no date', () => {
		const items = [
			at(new Date(2026, 2, 1, 9).toISOString()),
			at(new Date(2026, 2, 1, 18).toISOString()),
			at(new Date(2026, 2, 2, 9).toISOString()),
			at('not a date'),
			{ at: undefined, likes: 0 }
		];
		expect(countBy(items, (item) => item.at)).toEqual({ '2026-03-01': 2, '2026-03-02': 1 });
		expect(countBy(items, (item) => item.at, 'month')).toEqual({ '2026-03': 3 });
	});

	it('adds up amounts instead of counting when asked', () => {
		const items = [
			at(new Date(2026, 4, 3).toISOString(), 5),
			at(new Date(2026, 4, 3).toISOString(), 7)
		];
		expect(
			countBy(
				items,
				(item) => item.at,
				'day',
				(item) => item.likes
			)
		).toEqual({ '2026-05-03': 12 });
		expect(sum(items, (item) => item.likes)).toBe(12);
	});

	it('ranks without changing the list', () => {
		const items = [at('a', 1), at('b', 9), at('c', 4)];
		expect(top(items, 2, (item) => item.likes).map((item) => item.at)).toEqual(['b', 'c']);
		expect(items[0].at).toBe('a');
	});
});
