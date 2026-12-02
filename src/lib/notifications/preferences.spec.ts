import { describe, expect, it } from 'vitest';
import { change, filterable, ROWS, type Preferences } from './preferences.js';

const prefs = (): Preferences => {
	const filtered = { include: 'all', list: true, push: true };
	const plain = { list: true, push: true };
	return {
		chat: { include: 'all', push: true },
		follow: { ...filtered },
		like: { ...filtered },
		likeViaRepost: { ...filtered },
		mention: { ...filtered },
		quote: { ...filtered },
		reply: { ...filtered },
		repost: { ...filtered },
		repostViaRepost: { ...filtered },
		starterpackJoined: { ...plain },
		subscribedPost: { ...plain },
		unverified: { ...plain },
		verified: { ...plain }
	};
};

describe('change', () => {
	it('sends only the preference that changed, whole', () => {
		expect(change(prefs(), ['like'], { push: false })).toEqual({
			like: { include: 'all', list: true, push: false }
		});
	});

	it('narrows a preference to people followed', () => {
		expect(change(prefs(), ['reply'], { include: 'follows' })).toEqual({
			reply: { include: 'follows', list: true, push: true }
		});
	});

	it('keeps the preferences of one row the same', () => {
		const update = change(prefs(), ['starterpackJoined', 'verified', 'unverified'], {
			list: false
		});
		expect(update).toEqual({
			starterpackJoined: { list: false, push: true },
			verified: { list: false, push: true },
			unverified: { list: false, push: true }
		});
	});

	it('does not add a filter to a preference that has none', () => {
		expect(change(prefs(), ['subscribedPost'], { include: 'follows', push: false })).toEqual({
			subscribedPost: { list: true, push: false }
		});
	});

	it('leaves what it was given untouched', () => {
		const before = prefs();
		change(before, ['like'], { list: false });
		expect(before).toEqual(prefs());
	});
});

describe('ROWS', () => {
	it('covers every preference once, except chat', () => {
		const names = ROWS.flatMap((row) => row.names);
		expect([...names].sort()).toEqual(
			Object.keys(prefs())
				.filter((name) => name !== 'chat')
				.sort()
		);
		expect(new Set(names).size).toBe(names.length);
	});

	it('knows which preferences can be narrowed', () => {
		expect(filterable(prefs().like)).toBe(true);
		expect(filterable(prefs().verified)).toBe(false);
	});
});
