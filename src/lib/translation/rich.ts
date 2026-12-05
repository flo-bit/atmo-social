import { codeRanges } from '#lib/code/parse.js';
import { rot18, SPOILER } from '#lib/spoiler.js';

/**
 * Translating post text without breaking it. Mentions, links, tags and code are sent inside
 * numbered tags (`<x1>@bob</x1>`) so the sentence keeps its sense and its order, and come back
 * as they were, whatever the model wrote between the tags. A spoiler goes into the sentence
 * scrambled, as written; its words are translated on their own and scrambled again, so the
 * model can never move them out from under the cover. The text goes line by line, because the model joins lines, with
 * Markdown list, quote and heading marks kept in front. A line whose tags do not come back
 * whole is translated in pieces between them instead.
 */

type Facet = { index: { byteStart: number; byteEnd: number }; features: { $type?: string }[] };
export type RichText = { text: string; facets: unknown };
export type Translate = (text: string) => Promise<string>;

/** A stretch kept as written (facets, code), or a spoiler, whose words are translated. */
type Range = { start: number; end: number; spoiler?: { facet: Facet; bars: boolean } };
type Part = { plain: string } | { raw: string } | { range: Range; inner?: string };

const encoder = new TextEncoder();
const bytes = (text: string) => encoder.encode(text).length;
const TAG = /<\/?x\d+\s*\/?>/;
// List items, quotes and headings: marks the model would drop or move.
const PREFIX = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+|>[ \t>]*|#{1,6}[ \t]+)?/;
const WORDS = /\p{L}/u;

const isFacet = (facet: unknown): facet is Facet => {
	const index = (facet as Partial<Facet>)?.index;
	return (
		Number.isInteger(index?.byteStart) &&
		Number.isInteger(index?.byteEnd) &&
		index!.byteEnd > index!.byteStart &&
		Array.isArray((facet as Facet).features)
	);
};

/** String index of each UTF-8 byte offset that starts a character. */
function charIndexes(text: string): Map<number, number> {
	const map = new Map<number, number>();
	let byte = 0;
	for (let i = 0; i < text.length;) {
		map.set(byte, i);
		const code = text.codePointAt(i)!;
		byte += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
		i += code > 0xffff ? 2 : 1;
	}
	map.set(byte, text.length);
	return map;
}

/** Facets and code as string ranges, overlapping ones merged into one kept range. */
function ranges(text: string, facets: Facet[]): Range[] {
	const at = charIndexes(text);
	const found: Range[] = codeRanges(text).map(([start, end]) => ({ start, end }));
	for (const facet of facets) {
		let start = at.get(facet.index.byteStart);
		let end = at.get(facet.index.byteEnd);
		if (start === undefined || end === undefined) continue;
		if (!facet.features.some((feature) => feature?.$type === SPOILER)) {
			found.push({ start, end });
			continue;
		}
		const bars = text.slice(start - 2, start) === '||' && text.slice(end, end + 2) === '||';
		if (bars) [start, end] = [start - 2, end + 2];
		found.push({ start, end, spoiler: { facet, bars } });
	}
	found.sort((a, b) => a.start - b.start || b.end - a.end);
	const merged: Range[] = [];
	for (const range of found) {
		const last = merged.at(-1);
		if (last && range.start < last.end) {
			merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, range.end) };
		} else merged.push(range);
	}
	return merged;
}

/** The text cut into lines (each a list of parts) and line breaks between them. */
function lines(text: string, list: Range[]): Part[][] {
	const out: Part[][] = [[]];
	const plain = (value: string) =>
		value.split('\n').forEach((piece, index) => {
			if (index) out.push([{ raw: '\n' }], []);
			if (piece) out.at(-1)!.push({ plain: piece });
		});
	let pos = 0;
	for (const range of list) {
		plain(text.slice(pos, range.start));
		const value = text.slice(range.start, range.end);
		// A block of code stands on its own.
		if (!range.spoiler && value.includes('\n')) out.push([{ raw: value }], []);
		else out.at(-1)!.push({ range });
		pos = range.end;
	}
	plain(text.slice(pos));
	return out.filter((line) => line.length);
}

const spoilerWords = (text: string, range: Range) =>
	rot18(
		text.slice(
			range.start + (range.spoiler!.bars ? 2 : 0),
			range.end - (range.spoiler!.bars ? 2 : 0)
		)
	);

/** Translate a run of text, keeping the white space around it, which the model drops. */
async function run(value: string, translate: Translate): Promise<string> {
	if (!WORDS.test(value)) return value;
	const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(value)!;
	return before + (await translate(middle)) + after;
}

/** One line, with tags around what has to come back; undefined when they do not. */
async function tagged(
	text: string,
	parts: Part[],
	translate: Translate
): Promise<Part[] | undefined> {
	if (parts.some((part) => 'plain' in part && TAG.test(part.plain))) return;
	const kept = parts.filter((part): part is { range: Range } => 'range' in part);
	const source = parts
		.map((part) => {
			if ('plain' in part) return part.plain;
			if ('raw' in part) return part.raw;
			// A spoiler goes in scrambled and its words on their own (below): words the model moves
			// out of the tag would otherwise show uncovered.
			const id = kept.indexOf(part as { range: Range }) + 1;
			return `<x${id}>${text.slice(part.range.start, part.range.end)}</x${id}>`;
		})
		.join('');
	const result = await translate(source);
	const out: Part[] = [];
	const seen = new Set<number>();
	let pos = 0;
	for (const match of result.matchAll(/<x(\d+)>([\s\S]*?)<\/x\1>/g)) {
		const id = Number(match[1]);
		const part = kept[id - 1];
		if (!part || seen.has(id)) return;
		seen.add(id);
		if (match.index > pos) out.push({ plain: result.slice(pos, match.index) });
		out.push({ range: part.range });
		pos = match.index + match[0].length;
	}
	if (pos < result.length) out.push({ plain: result.slice(pos) });
	if (seen.size !== kept.length) return;
	if (out.some((part) => 'plain' in part && TAG.test(part.plain))) return;
	return Promise.all(
		out.map(async (part) =>
			'range' in part && part.range.spoiler
				? { range: part.range, inner: await run(spoilerWords(text, part.range), translate) }
				: part
		)
	);
}

/** One line in pieces: the text between kept stretches, and each spoiler's words. */
function pieces(text: string, parts: Part[], translate: Translate): Promise<Part[]> {
	return Promise.all(
		parts.map(async (part): Promise<Part> => {
			if ('plain' in part) return { plain: await run(part.plain, translate) };
			if ('range' in part && part.range.spoiler)
				return { range: part.range, inner: await run(spoilerWords(text, part.range), translate) };
			return part;
		})
	);
}

async function line(text: string, parts: Part[], translate: Translate): Promise<Part[]> {
	const words = parts.some(
		(part) =>
			('plain' in part && WORDS.test(part.plain)) ||
			('range' in part && part.range.spoiler && WORDS.test(spoilerWords(text, part.range)))
	);
	if (!words) return parts;
	// Marks in front and white space at the end stay where they are.
	const head: Part[] = [];
	const tail: Part[] = [];
	const first = parts[0];
	if ('plain' in first) {
		const prefix = PREFIX.exec(first.plain)![0];
		if (prefix) {
			head.push({ raw: prefix });
			parts = [{ plain: first.plain.slice(prefix.length) }, ...parts.slice(1)];
		}
	}
	const last = parts.at(-1)!;
	if ('plain' in last) {
		const space = /\s*$/.exec(last.plain)![0];
		if (space) {
			tail.push({ raw: space });
			parts = [...parts.slice(0, -1), { plain: last.plain.slice(0, -space.length) }];
		}
	}
	parts = parts.filter((part) => !('plain' in part) || part.plain);
	const body = (await tagged(text, parts, translate)) ?? (await pieces(text, parts, translate));
	return [...head, ...body, ...tail];
}

/** The model starts some lines in lower case; they keep the capital they had. */
const capitalized =
	(translate: Translate): Translate =>
	async (text) => {
		const out = await translate(text);
		const first = /\p{L}/u.exec(text)?.[0];
		const at = out.search(/\p{L}/u);
		if (!first || at < 0 || first === first.toLowerCase()) return out;
		return out.slice(0, at) + out[at].toUpperCase() + out.slice(at + 1);
	};

/**
 * Post text and facets in another language. Facets other than spoilers keep their words and
 * features, at their new place; code is kept as written.
 */
export async function translateRichText(
	text: string,
	facets: unknown,
	translate: Translate
): Promise<RichText> {
	const list = (Array.isArray(facets) ? facets : []).filter(isFacet);
	const at = charIndexes(text);
	translate = capitalized(translate);
	const translated = await Promise.all(
		lines(text, ranges(text, list)).map((parts) => line(text, parts, translate))
	);
	let out = '';
	const outFacets: Facet[] = [];
	for (const part of translated.flat()) {
		if ('plain' in part) out += part.plain;
		else if ('raw' in part) out += part.raw;
		else if (part.range.spoiler) {
			const { facet, bars } = part.range.spoiler;
			const words = part.inner?.trim() ? part.inner : spoilerWords(text, part.range);
			if (bars) out += '||';
			const byteStart = bytes(out);
			out += rot18(words);
			outFacets.push({ ...facet, index: { byteStart, byteEnd: bytes(out) } });
			if (bars) out += '||';
		} else {
			// Kept as written, with the facets inside it moved along.
			const shift = bytes(out) - bytes(text.slice(0, part.range.start));
			for (const facet of list) {
				const start = at.get(facet.index.byteStart);
				const end = at.get(facet.index.byteEnd);
				if (start === undefined || end === undefined) continue;
				if (start >= part.range.start && end <= part.range.end)
					outFacets.push({
						...facet,
						index: {
							byteStart: facet.index.byteStart + shift,
							byteEnd: facet.index.byteEnd + shift
						}
					});
			}
			out += text.slice(part.range.start, part.range.end);
		}
	}
	return { text: out, facets: outFacets };
}
