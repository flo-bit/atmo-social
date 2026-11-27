import { describe, expect, it } from 'vitest';
import { parseMarkdown, parsePlainText } from '@atmo-dev/kit/richtext';
import { hideSpoilers, markSpoilers, rot18, showSpoilers, SPOILER } from './spoiler.js';

const bytes = (text: string) => new TextEncoder().encode(text).length;

describe('rot18', () => {
	it('rotates letters and digits and undoes itself', () => {
		expect(rot18('Hello 2026!')).toBe('Uryyb 7571!');
		expect(rot18(rot18('Zoë dies in S04E12'))).toBe('Zoë dies in S04E12');
	});
});

describe('hideSpoilers', () => {
	it('scrambles each spoiler and marks it with a facet', () => {
		const link = { index: { byteStart: 0, byteEnd: 2 }, features: [] };
		const { text, facets } = hideSpoilers('é: ||test|| and ||two words||', [link]);
		expect(text).toBe('é: ||grfg|| and ||gjb jbeqf||');
		expect(bytes(text)).toBe(bytes('é: ||test|| and ||two words||'));
		expect(facets).toEqual([
			link,
			{ index: { byteStart: 6, byteEnd: 10 }, features: [{ $type: SPOILER }] },
			{ index: { byteStart: 19, byteEnd: 28 }, features: [{ $type: SPOILER }] }
		]);
	});
	it('drops a link inside a spoiler and keeps one outside', () => {
		const facet = (text: string, word: string) => {
			const byteStart = bytes(text.slice(0, text.indexOf(word)));
			return { index: { byteStart, byteEnd: byteStart + bytes(word) }, features: [] };
		};
		const text = 'a.com ||see b.com||';
		const outside = facet(text, 'a.com');
		const { facets } = hideSpoilers(text, [outside, facet(text, 'b.com')]);
		expect(facets).toEqual([outside, expect.objectContaining({ features: [{ $type: SPOILER }] })]);
	});
	it('takes spaced bars, as parfait does', () => {
		expect(hideSpoilers('a || b 1 || c', []).text).toBe('a || o 6 || c');
	});
	it('leaves code, bars inside words and bars across lines alone', () => {
		for (const text of ['a||b||c', '`a || b || c`', '```\nx || y || z\n```', 'a ||\nb||', '|| ||'])
			expect(hideSpoilers(text, [])).toEqual({ text, facets: [] });
	});
});

const inlines = (text: string, facets: unknown, parse = parseMarkdown) =>
	(markSpoilers(parse(showSpoilers(text, facets), { facets }).children)[0] as any).children;

describe('showSpoilers', () => {
	it('reads back what was saved', () => {
		const { text, facets } = hideSpoilers('so ||Zoë wins|| ok', []);
		for (const parse of [parseMarkdown, parsePlainText])
			expect(inlines(text, facets, parse)).toEqual([
				{ type: 'text', value: 'so ' },
				{ type: 'spoiler', id: 1, children: [{ type: 'text', value: 'Zoë wins' }] },
				{ type: 'text', value: ' ok' }
			]);
	});
	it('reads a spoiler from parfait, spaces and all', () => {
		const text = '||guvf zvtug ybbx jrveq 83492 ""ŕŕ$$^^  || a || b\na || b a || c';
		const facets = [
			{
				index: { byteStart: 2, byteEnd: bytes(text.slice(0, text.indexOf('  ||') + 2)) },
				features: [{ $type: 'social.parfait.richtext.facet#spoiler' }]
			}
		];
		expect(inlines(text, facets)).toEqual([
			{
				type: 'spoiler',
				id: 1,
				children: [{ type: 'text', value: 'this might look weird 38947 ""ŕŕ$$^^  ' }]
			},
			{ type: 'text', value: ' a || b' },
			{ type: 'break' },
			{ type: 'text', value: 'a || b a || c' }
		]);
	});
	it('covers a spoiler across Markdown, its pieces under one id', () => {
		const { text, facets } = hideSpoilers('||a **b**|| c ||d||', []);
		expect(inlines(text, facets)).toEqual([
			{ type: 'spoiler', id: 1, children: [{ type: 'text', value: 'a ' }] },
			{
				type: 'strong',
				children: [{ type: 'spoiler', id: 1, children: [{ type: 'text', value: 'b' }] }]
			},
			{ type: 'text', value: ' c ' },
			{ type: 'spoiler', id: 2, children: [{ type: 'text', value: 'd' }] }
		]);
	});
	it('leaves bars without the facet as they are, and still reads Markdown', () => {
		expect(inlines('||a|| **b**', undefined)).toEqual([
			{ type: 'text', value: '||a|| ' },
			{ type: 'strong', children: [{ type: 'text', value: 'b' }] }
		]);
	});
	it('keeps other facets in place', () => {
		const text = 'é ||see|| https://example.com';
		const at = bytes('é ||see|| ');
		const link = {
			index: { byteStart: at, byteEnd: bytes(text) },
			features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://example.com/' }]
		};
		const saved = hideSpoilers(text, [link]);
		const nodes = inlines(saved.text, saved.facets);
		expect(nodes[1]).toMatchObject({ type: 'spoiler' });
		expect(nodes.at(-1)).toMatchObject({ type: 'link', url: 'https://example.com/' });
	});
	it('gives code its bars back', () => {
		const facets = [{ index: { byteStart: 6, byteEnd: 7 }, features: [{ $type: SPOILER }] }];
		expect(inlines('``a ||o|| c``', facets)).toEqual([{ type: 'code', value: 'a ||b|| c' }]);
	});
});
