import { describe, expect, it } from 'vitest';
import { parseMarkdown } from '@atmo-dev/kit/richtext';
import { markSpoilers, rot18, showSpoilers, SPOILER } from '#lib/spoiler.js';
import { translateRichText } from './rich.js';

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;
const MENTION = 'app.bsky.richtext.facet#mention';
const LINK = 'app.bsky.richtext.facet#link';
const TAG = 'app.bsky.richtext.facet#tag';

/** A facet over the first occurrence of `word` in `text`. */
function facet(text: string, word: string, feature: Record<string, string>) {
	const byteStart = bytes(text.slice(0, text.indexOf(word)));
	return { index: { byteStart, byteEnd: byteStart + bytes(word) }, features: [feature] };
}
/** The text each facet points at. */
const covered = (text: string, facets: unknown) =>
	(facets as { index: { byteStart: number; byteEnd: number } }[]).map(({ index }) =>
		new TextDecoder().decode(encoder.encode(text).slice(index.byteStart, index.byteEnd))
	);

/** A pretend model: replaces words from a dictionary, keeps everything else, logs its input. */
function model(words: Record<string, string>, log: string[] = []) {
	return async (text: string) => {
		log.push(text);
		return Object.entries(words).reduce((out, [from, to]) => out.replaceAll(from, to), text);
	};
}

describe('translateRichText', () => {
	it('keeps a mention, link and tag with their features, at their new place', async () => {
		const text = 'Grüße an @bob.test, lies ünser.de/x über #Berlin';
		const facets = [
			facet(text, '@bob.test', { $type: MENTION, did: 'did:plc:bob' }),
			facet(text, 'ünser.de/x', { $type: LINK, uri: 'https://ünser.de/x' }),
			facet(text, '#Berlin', { $type: TAG, tag: 'Berlin' })
		];
		const log: string[] = [];
		const out = await translateRichText(
			text,
			facets,
			model({ 'Grüße an': 'Greetings to', lies: 'read', über: 'about' }, log)
		);
		expect(out.text).toBe('Greetings to @bob.test, read ünser.de/x about #Berlin');
		expect(covered(out.text, out.facets)).toEqual(['@bob.test', 'ünser.de/x', '#Berlin']);
		expect((out.facets as { features: unknown[] }[]).map((f) => f.features)).toEqual(
			facets.map((f) => f.features)
		);
		// One request for the line, with the kept words tagged.
		expect(log).toEqual([
			'Grüße an <x1>@bob.test</x1>, lies <x2>ünser.de/x</x2> über <x3>#Berlin</x3>'
		]);
	});

	it('keeps the words of a facet even when the model changes them, and follows its order', async () => {
		const text = 'Gestern #Sonne mit @anna.test';
		const facets = [
			facet(text, '#Sonne', { $type: TAG, tag: 'Sonne' }),
			facet(text, '@anna.test', { $type: MENTION, did: 'did:plc:anna' })
		];
		const swap = async () => 'With <x2>@ANNA</x2> yesterday <x1>#sun</x1>';
		const out = await translateRichText(text, facets, swap);
		expect(out.text).toBe('With @anna.test yesterday #Sonne');
		expect(covered(out.text, out.facets)).toEqual(['@anna.test', '#Sonne']);
		expect((out.facets as { features: { $type: string }[] }[])[0].features[0].$type).toBe(MENTION);
	});

	it('translates around the facets when the model loses a tag', async () => {
		const text = 'Hallo @bob.test und willkommen';
		const facets = [facet(text, '@bob.test', { $type: MENTION, did: 'did:plc:bob' })];
		const log: string[] = [];
		const lossy = async (input: string) => {
			log.push(input);
			if (input.includes('<x1>')) return 'Hello and welcome';
			return input === 'Hallo' ? 'Hello' : input === 'und willkommen' ? 'and welcome' : input;
		};
		const out = await translateRichText(text, facets, lossy);
		expect(out.text).toBe('Hello @bob.test and welcome');
		expect(covered(out.text, out.facets)).toEqual(['@bob.test']);
		expect(log.slice(1).sort()).toEqual(['Hallo', 'und willkommen']);
	});

	it('goes line by line, keeping list marks, quotes, blank lines and code', async () => {
		const text =
			'- Erster Punkt\n- Zweiter Punkt\n\n> Zitat hier\n\n```\nKein Text\n```\nund `Code` hier';
		const log: string[] = [];
		const out = await translateRichText(
			text,
			[],
			model(
				{
					'Erster Punkt': 'First point',
					'Zweiter Punkt': 'Second point',
					'Zitat hier': 'Quote here',
					und: 'and',
					hier: 'here'
				},
				log
			)
		);
		expect(out.text).toBe(
			'- First point\n- Second point\n\n> Quote here\n\n```\nKein Text\n```\nand `Code` here'
		);
		expect(log).not.toContain(expect.stringContaining('Kein Text'));
		expect(log).toContain('und <x1>`Code`</x1> hier');
	});

	it('translates a spoiler inside its bars and hides it again', async () => {
		const shown = 'Am Ende ||stirbt er|| leider';
		const at = shown.indexOf('stirbt er');
		const hidden = shown.slice(0, at) + rot18('stirbt er') + shown.slice(at + 'stirbt er'.length);
		const byteStart = bytes(hidden.slice(0, at));
		const spoiler = {
			index: { byteStart, byteEnd: byteStart + bytes('stirbt er') },
			features: [{ $type: SPOILER }]
		};
		const log: string[] = [];
		const out = await translateRichText(
			hidden,
			[spoiler],
			model({ 'Am Ende': 'In the end', 'stirbt er': 'he dies', leider: 'sadly' }, log)
		);
		// The sentence goes with the spoiler scrambled; its words go on their own, and come back
		// scrambled under a spoiler facet.
		expect(log).toEqual([`Am Ende <x1>||${rot18('stirbt er')}||</x1> leider`, 'stirbt er']);
		expect(out.text).toBe(`In the end ||${rot18('he dies')}|| sadly`);
		expect(covered(out.text, out.facets)).toEqual([rot18('he dies')]);
		// And it is still a spoiler where the app draws it.
		const blocks = markSpoilers(parseMarkdown(showSpoilers(out.text, out.facets)).children);
		const paragraph = blocks[0] as { children: { type: string; children?: unknown[] }[] };
		expect(paragraph.children.map((node) => node.type)).toEqual(['text', 'spoiler', 'text']);
		expect(paragraph.children[1].children).toEqual([{ type: 'text', value: 'he dies' }]);
	});

	it('never shows spoiler words the model moves out of their tag', async () => {
		const words = 'der Butler';
		const hidden = `Es war ||${rot18(words)}||.`;
		const byteStart = bytes('Es war ||');
		const spoiler = {
			index: { byteStart, byteEnd: byteStart + bytes(words) },
			features: [{ $type: SPOILER }]
		};
		// A model that empties the tag and writes its words after it.
		const out = await translateRichText(hidden, [spoiler], async (text) =>
			text.replace(/<x1>(.*)<\/x1>/, '<x1></x1> $1').replace('der Butler', 'the butler')
		);
		expect(out.text).not.toContain('the butler');
		expect(covered(out.text, out.facets)).toEqual([rot18('the butler')]);
	});

	it('keeps Markdown the model keeps, and text with nothing to translate as it is', async () => {
		const log: string[] = [];
		const out = await translateRichText(
			'Das ist **sehr** gut\n\n🎉🎉\n',
			[],
			model({ 'Das ist': 'That is', sehr: 'very', gut: 'good' }, log)
		);
		expect(out.text).toBe('That is **very** good\n\n🎉🎉\n');
		expect(log).toEqual(['Das ist **sehr** gut']);
	});

	it('does not trust tags the post itself contains', async () => {
		const text = 'Schreib <x1>so</x1> @bob.test';
		const facets = [facet(text, '@bob.test', { $type: MENTION, did: 'did:plc:bob' })];
		const log: string[] = [];
		const out = await translateRichText(text, facets, model({ Schreib: 'Write' }, log));
		expect(log).toEqual(['Schreib <x1>so</x1>']);
		expect(out.text).toBe('Write <x1>so</x1> @bob.test');
		expect(covered(out.text, out.facets)).toEqual(['@bob.test']);
	});

	it('keeps a capital the model dropped', async () => {
		const lower = async (text: string) => text.toLowerCase();
		expect((await translateRichText('- Schöne Bilder\n- ok', [], lower)).text).toBe(
			'- Schöne bilder\n- ok'
		);
	});

	it('ignores facets that do not fit the text', async () => {
		const out = await translateRichText(
			'Hallo',
			[{ index: { byteStart: 2, byteEnd: 99 }, features: [] }, 'junk'],
			model({ Hallo: 'Hello' })
		);
		expect(out).toEqual({ text: 'Hello', facets: [] });
	});
});
