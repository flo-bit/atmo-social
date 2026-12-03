import { describe, expect, it } from 'vitest';
import { parseArticleText } from '@atmo-dev/kit/articles-data';
import { collect, externalBody, hastMarkup, markdownBody, oversized, texMarkup } from './body.js';
import { readableElsewhere as readable } from './records.js';

const did = 'did:plc:abc';
const block = (type: string, fields: Record<string, unknown>) => ({
	$type: 'pub.leaflet.pages.linearDocument#block',
	block: { $type: `pub.leaflet.blocks.${type}`, ...fields }
});
const leaflet = (...blocks: unknown[]) => ({
	title: 'A post',
	content: {
		$type: 'pub.leaflet.content',
		pages: [{ $type: 'pub.leaflet.pages.linearDocument', blocks }]
	}
});
const text = block('text', { plaintext: 'Hello', facets: [] });
const poll = block('poll', {
	pollRef: { uri: `at://${did}/pub.leaflet.poll.definition/3kpoll`, cid: 'bafyreia' }
});

describe('posts made elsewhere', () => {
	it('knows the formats it can show by name', () => {
		expect(readable(leaflet(text))).toBe(true);
		expect(readable({ content: { $type: 'blog.pckt.content' } })).toBe(true);
		expect(readable({ content: { $type: 'com.example.unknown' } })).toBe(false);
		expect(readable({ title: 'Only a title' })).toBe(false);
		expect(readable(null)).toBe(false);
	});

	it('shows text, and renders formulas for it', async () => {
		const body = await externalBody(leaflet(text, block('math', { tex: 'x^2' })), did);
		expect(body?.incomplete).toBe(false);
		expect(body?.math['x^2']).toContain('katex');
		expect(body?.document.authorDid).toBe(did);
	});

	it('highlights code, under the names Leaflet gives languages', async () => {
		const code = async (language: string) =>
			Object.values(
				(await externalBody(leaflet(block('code', { plaintext: 'const a = 1', language })), did))
					?.code ?? {}
			);
		expect((await code('ts-tags'))[0]).toContain('hljs-keyword');
		expect((await code('javascript'))[0]).toContain('hljs-keyword');
		expect(await code('klingon')).toEqual([]);
	});

	it('says so when parts only work on the post’s own site', async () => {
		expect((await externalBody(leaflet(text, poll), did))?.incomplete).toBe(true);
	});

	it('has nothing to show for a post of only such parts, an empty one or an unknown format', async () => {
		expect(await externalBody(leaflet(poll), did)).toBeNull();
		expect(await externalBody(leaflet(), did)).toBeNull();
		expect(await externalBody({ content: { $type: 'com.example.unknown' } }, did)).toBeNull();
	});
});

describe('images of posts made elsewhere', () => {
	const blob = (link: string) => ({
		$type: 'blob',
		ref: { $link: link },
		mimeType: 'image/png',
		size: 1
	});
	const a = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
	const b = 'bafkreibmowpffr6mk4p5r7nsnalpafawjig4aqe3wmhqiiyvthub3whruq';
	const c = 'bafkreiefnl6obbto2bm3ucu3tujf77bs6yej43p5756qgawaeismht7l4i';

	it('keeps the size the record gives, and lists uploaded images without one', async () => {
		const body = await externalBody(
			leaflet(
				block('image', { image: blob(a), aspectRatio: { width: 1600, height: 900 }, alt: '' }),
				block('image', { image: blob(b), alt: '' }),
				// Proportions only: kept for its space, and measured for its pixels.
				block('image', { image: blob(c), aspectRatio: { width: 4, height: 3 }, alt: '' }),
				text
			),
			did
		);
		expect(body?.sizes).toEqual({
			[a]: { width: 1600, height: 900 },
			[c]: { width: 1000, height: 750 }
		});
		expect(body?.unsized).toEqual([b, c]);
		expect(body?.lead).toContain(a);
	});

	it('takes pckt’s natural size, and sizes for images on other sites', async () => {
		const pckt = (attrs: Record<string, unknown>) => ({ $type: 'blog.pckt.block.image', attrs });
		const body = await externalBody(
			{
				content: {
					$type: 'blog.pckt.content',
					items: [
						{ $type: 'blog.pckt.block.text', plaintext: 'Hello' },
						{ $type: 'blog.pckt.block.text', plaintext: 'Again' },
						{ $type: 'blog.pckt.block.text', plaintext: 'And again' },
						pckt({ src: `blob:${a}`, blob: blob(a), naturalWidth: 800, naturalHeight: 600 }),
						pckt({ src: 'https://example.com/a.jpg', aspectRatio: { width: 4, height: 3 } }),
						pckt({ src: 'https://example.com/b.jpg' })
					]
				}
			},
			did
		);
		expect(body?.sizes).toEqual({
			[a]: { width: 800, height: 600 },
			'https://example.com/a.jpg': { width: 1000, height: 750 }
		});
		// An image on another site is not measured here.
		expect(body?.unsized).toEqual([]);
		// Not among the first blocks: nothing loads ahead.
		expect(body?.lead).toBeUndefined();
	});
});

describe('posts written on atmo.blog', () => {
	const cid = 'bafkreigh2akiscaildcqabsyg3dfr6chu3fgpregiymsck7e7aqa4s52zy';
	const article = (text: string) => ({
		rkey: '3doc',
		publication: '3pub',
		title: 'A post',
		publishedAt: '2026-12-01T10:00:00.000Z',
		text,
		images: [{ $type: 'blob' as const, ref: { $link: cid }, mimeType: 'image/png', size: 1 }]
	});

	it('finds code and formulas wherever a block can be', () => {
		const found = collect(
			parseArticleText(
				'```ts\nconst a = 1\n```\n\n> ```js\n> let b\n> ```\n\n- item\n\n  ```\n  plain\n  ```\n\nInline $x^2$ and\n\n$$\ny^2\n$$'
			)
		);
		expect(found.codes).toEqual([
			{ value: 'const a = 1', lang: 'ts' },
			{ value: 'let b', lang: 'js' }
		]);
		expect(found.formulas.map(({ value, display }) => [value, display])).toEqual([
			['x^2', false],
			['y^2', true]
		]);
	});

	it('is parsed, highlighted and its formulas rendered', async () => {
		const body = await markdownBody(article('# Title\n\n```ts\nconst a = 1\n```\n\n$$\nx^2\n$$'));
		expect(body.content.children.map((node) => node.type)).toEqual([
			'heading',
			'codeBlock',
			'math'
		]);
		expect(Object.values(body.code)[0]).toContain('hljs-keyword');
		expect(Object.values(body.math)[0]).toContain('katex');
		expect(body.images).toEqual([cid]);
	});
});

describe('formulas', () => {
	it('render, large ones too, and those KaTeX draws with its own wide pictures', async () => {
		const matrix = `\\begin{pmatrix}${Array.from({ length: 30 }, () => 'a & b & c').join('\\\\')}\\end{pmatrix}`;
		for (const tex of [
			'x^2',
			matrix,
			'\\rule{5em}{3em}',
			'\\sqrt{2}',
			'\\sqrt{x^2+y^2}',
			'\\xrightarrow{f}',
			'\\overbrace{abc}',
			'\\underbrace{abc}',
			'\\widehat{abc}'
		]) {
			const markup = await texMarkup(tex, true);
			expect(markup, tex).toContain('katex');
			expect(markup, tex).not.toContain('katex-error');
		}
	});

	it('are cut down to size by KaTeX when they ask for a huge rule or space', async () => {
		for (const tex of [
			'\\rule{100000em}{100000em}',
			'\\hspace{90000em}',
			'x\\kern90000em y',
			'\\rule{1e22em}{1em}',
			'\\rule{100000pt}{2pt}'
		]) {
			const markup = await texMarkup(tex, true);
			expect(markup, tex).toContain('katex');
			// No length it draws with is larger than `maxSize`, whatever the source said.
			const drawn = [...markup!.matchAll(/style="([^"]*)"/g)].flatMap(([, style]) =>
				[...style.matchAll(/(-?[\d.]+(?:e[+-]?\d+)?)em/gi)].map(([, length]) => Number(length))
			);
			expect(Math.max(...drawn.map(Math.abs)), tex).toBeLessThanOrEqual(20);
		}
	});

	it('are shown as their source when they ask for a huge negative length, which KaTeX lets through', async () => {
		for (const tex of [
			'\\hspace{-90000em}',
			'x\\kern-90000em y',
			'\\raisebox{-9000em}{x}',
			'\\rule[-9000em]{1em}{1em}'
		])
			expect(await texMarkup(tex, true), tex).toBeUndefined();
		expect(oversized('<span style="margin-left:-90000em;"></span>')).toBe(true);
		expect(oversized('<span style="height:1e22em;"></span>')).toBe(true);
		expect(oversized('<svg width="400em"></svg><span style="height:3em;"></span>')).toBe(false);
		// In a post, such a formula has no markup: the reader shows its source.
		const body = await externalBody(
			leaflet(text, block('math', { tex: '\\hspace{-90000em}' })),
			did
		);
		expect(body?.math).toEqual({});
	});
});

describe('highlighted markup', () => {
	it('is escaped text in spans, whatever the code says', () => {
		expect(
			hastMarkup({
				type: 'root',
				children: [
					{
						type: 'element',
						properties: { className: ['hljs-string', 'x" onload="alert(1)'] },
						children: [{ type: 'text', value: '"<script>&\'' }]
					},
					{ type: 'text', value: ' </span>' }
				]
			})
		).toBe('<span class="hljs-string">&#34;&#60;script&#62;&#38;&#39;</span> &#60;/span&#62;');
	});
});
