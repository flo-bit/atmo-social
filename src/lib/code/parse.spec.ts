import { describe, expect, it } from 'vitest';
import { facetsWithin, hasCode, splitCode } from './parse.js';

describe('splitCode', () => {
	it('separates prose, inline code and fenced blocks', () => {
		const text = 'Use `npm i` then:\n```ts\nconst a = 1;\n```\ndone';
		expect(splitCode(text).map((p) => [p.type, p.value])).toEqual([
			['text', 'Use '],
			['inline', 'npm i'],
			['text', ' then:\n'],
			['fence', 'const a = 1;'],
			['text', '\ndone']
		]);
		expect(splitCode(text)[3]).toMatchObject({ lang: 'ts' });
	});
	it('leaves unbalanced backticks alone', () => {
		expect(hasCode("it's a ` lonely tick")).toBe(false);
		expect(splitCode('a ` b')).toEqual([{ type: 'text', value: 'a ` b', start: 0, end: 5 }]);
	});
	it('treats a one-line triple fence as inline', () => {
		expect(splitCode('```x = 1```')).toEqual([{ type: 'inline', value: 'x = 1' }]);
	});
});

describe('facetsWithin', () => {
	it('re-bases facets by UTF-8 bytes and drops those outside the slice', () => {
		const text = 'é `c` @bob.test';
		const start = text.indexOf(' @');
		// "é" is two bytes, so the slice starts at byte 6 and the mention at byte 7.
		const facets = [
			{ index: { byteStart: 7, byteEnd: 16 }, features: [{ did: 'did:plc:b' }] },
			{ index: { byteStart: 3, byteEnd: 6 }, features: [] }
		];
		expect(facetsWithin(text, facets, start, text.length)).toEqual([
			{ index: { byteStart: 1, byteEnd: 10 }, features: [{ did: 'did:plc:b' }] }
		]);
		expect(facetsWithin(text, 'nonsense', 0, 3)).toEqual([]);
	});
});
