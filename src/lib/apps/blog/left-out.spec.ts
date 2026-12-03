import { buildRenderTree, type BlockNode } from '@standard-reader/renderer-core';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { ELSEWHERE_ONLY, leftOut } from './left-out.js';
import StandardBody from './StandardBody.svelte';

const did = 'did:plc:abcdefghijklmnopqrstuvwx';
const HOSTILE =
	'<iframe srcdoc="<script>window.pwned=1</script>"></iframe><script>pwned()</script>';
const uri = (collection: string) => `at://${did}/${collection}/3kabc`;

const leaflet = (...blocks: Record<string, unknown>[]) => ({
	$type: 'pub.leaflet.content',
	pages: [
		{
			$type: 'pub.leaflet.pages.linearDocument',
			blocks: blocks.map((block) => ({ $type: 'pub.leaflet.pages.linearDocument#block', block }))
		}
	]
});

// One document per format, each with text that must show and blocks that must not.
const documents: Record<string, unknown> = {
	leaflet: leaflet(
		{ $type: 'pub.leaflet.blocks.text', plaintext: 'Shown in Leaflet', facets: [] },
		{
			$type: 'pub.leaflet.blocks.poll',
			pollRef: { uri: uri('pub.leaflet.poll.definition'), cid: 'bafy' }
		},
		{ $type: 'pub.leaflet.blocks.signup' },
		{ $type: 'pub.leaflet.blocks.standardSitePost', uri: uri('site.standard.document') },
		{ $type: 'pub.leaflet.blocks.standardSitePublication', uri: uri('site.standard.publication') },
		{ $type: 'pub.leaflet.blocks.somethingNew', html: HOSTILE }
	),
	pckt: {
		$type: 'blog.pckt.content',
		items: [
			{ $type: 'blog.pckt.block.text', plaintext: 'Shown in pckt' },
			{ $type: 'blog.pckt.block.gallery', ref: uri('blog.pckt.gallery') },
			{ $type: 'blog.pckt.block.noteEmbed', noteRef: { uri: uri('blog.pckt.note'), cid: 'bafy' } },
			{ $type: 'blog.pckt.block.somethingNew', html: HOSTILE }
		]
	},
	offprint: {
		$type: 'app.offprint.content',
		items: [
			{ $type: 'app.offprint.block.text', plaintext: 'Shown in Offprint' },
			{ $type: 'app.offprint.block.component', component: uri('app.offprint.component') },
			{ $type: 'app.offprint.block.somethingNew', html: HOSTILE }
		]
	},
	markdown: {
		$type: 'site.standard.content.markdown',
		text: `Shown in Markdown\n\n${HOSTILE}\n\n<div onclick="pwned()">raw</div>`
	}
};

const types = (nodes: BlockNode[]): string[] => nodes.map((node) => node.type);

describe('blocks that only work on the post’s own site', () => {
	it('each has an explicit empty drawing, by the renderer’s own names', () => {
		const named = [
			...Object.keys(leftOut.shared(0)),
			...Object.keys(leftOut.leaflet(0)).map((name) => `leaflet.${name}`),
			...Object.keys(leftOut.pckt(0)).map((name) => `pckt.${name}`),
			...Object.keys(leftOut.offprint(0)).map((name) => `offprint.${name}`)
		];
		expect(named.sort()).toEqual([...ELSEWHERE_ONLY].sort());
	});

	it('are all in these documents, except the one this renderer does not have yet', () => {
		const seen = new Set(
			Object.values(documents).flatMap((content) =>
				types(buildRenderTree({ content, authorDid: did })?.children ?? [])
			)
		);
		const missing = [...ELSEWHERE_ONLY].filter((type) => !seen.has(type));
		// `htmlEmbed` comes with renderer 0.5. When this fails after an upgrade, add a document
		// with one above: the next test then proves it draws nothing.
		expect(missing).toEqual(['htmlEmbed']);
	});

	it.each(Object.entries(documents))('draw nothing in a %s post', (name, content) => {
		const { body } = render(StandardBody, {
			props: { document: { content, authorDid: did }, baseUrl: 'https://a.example/post' }
		});
		expect(body).toContain('Shown in');
		expect(body).not.toMatch(/<iframe|srcdoc|<script|<object|<embed|onclick=|pwned/i);
		// Nothing of the blocks' own records either: no address of theirs is in the page.
		expect(body).not.toContain('3kabc');
		void name;
	});
});
