import { describe, expect, it } from 'vitest';
import { pick, readMode } from './pick.js';

describe('Automatic 3D photos', () => {
	it('takes the photos nearest the middle of the window, at most three', () => {
		const chosen = pick(
			[
				{ key: 'a', distance: 400 },
				{ key: 'b', distance: 20 },
				{ key: 'c', distance: 900 },
				{ key: 'd', distance: 150 },
				{ key: 'b', distance: 600 }
			],
			new Set(),
			3
		);
		expect([...chosen]).toEqual(['b', 'd', 'a']);
	});

	it('leaves out a photo turned off, wherever it shows up again', () => {
		const off = new Set(['b']);
		const chosen = pick(
			[
				{ key: 'b', distance: 0 },
				{ key: 'a', distance: 300 },
				{ key: 'b', distance: 10, first: true }
			],
			off,
			3
		);
		expect([...chosen]).toEqual(['a']);
	});

	it('puts the photo viewer’s photo first', () => {
		const chosen = pick(
			[
				{ key: 'a', distance: 0 },
				{ key: 'b', distance: 0 },
				{ key: 'v', distance: 800, first: true }
			],
			new Set(),
			2
		);
		expect([...chosen]).toEqual(['v', 'a']);
	});
});

describe('the 3D photos setting', () => {
	it('reads the old on and off as Button and Off', () => {
		expect(readMode(true)).toBe('button');
		expect(readMode(false)).toBe('off');
	});

	it('reads the three choices, and nothing else', () => {
		expect(readMode('off')).toBe('off');
		expect(readMode('button')).toBe('button');
		expect(readMode('auto')).toBe('auto');
		for (const value of ['on', 1, null, undefined, {}]) expect(readMode(value)).toBeUndefined();
	});
});
