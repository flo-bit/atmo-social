import type { RichTextBlock, RichTextInline } from '@atmo-dev/kit/richtext';
import { codeRanges } from './code/parse.js';

/**
 * Spoilers in post text, written `||like this||`. A post is saved with the hidden words in
 * ROT18 (ROT13 for letters, ROT5 for digits) and a facet over them, so apps that do not know
 * the facet show scrambled text. The facet is parfait's, which reads and writes the same
 * form. Only words under the facet are a spoiler; bars alone, in a post from elsewhere, stay
 * as they are.
 */
export const SPOILER = 'social.parfait.richtext.facet#spoiler';

type Facet = { index: { byteStart: number; byteEnd: number }; features: { $type: string }[] };
export type Spoiler = { type: 'spoiler'; id: number; children: Inline[] };
export type Inline = RichTextInline | Spoiler;

// Parfait's rule: on one line, with something between the bars (spaces around it are fine,
// `|| like this ||`), and no letter, digit or bar straight before or after them.
const WRITTEN = /(?<![\p{L}\p{N}|])\|\|([^\n]*?\S[^\n]*?)\|\|(?![\p{L}\p{N}|])/gu;
// Stand-ins for the delimiters while the text is parsed. They are as long as `||`, so
// facets still point at the right bytes, and no Markdown rule gives them a meaning.
const OPEN = '\x01\x01';
const CLOSE = '\x02\x02';
const STAND_IN = new RegExp(`(${OPEN}|${CLOSE})`);
const encoder = new TextEncoder();

/** ROT18 of one character code; its own inverse. */
function rotate(code: number): number {
	if (code >= 48 && code <= 57) return ((code - 48 + 5) % 10) + 48;
	if (code >= 65 && code <= 90) return ((code - 65 + 13) % 26) + 65;
	if (code >= 97 && code <= 122) return ((code - 97 + 13) % 26) + 97;
	return code;
}
export const rot18 = (text: string) =>
	text.replace(/[a-z0-9]/gi, (char) => String.fromCharCode(rotate(char.charCodeAt(0))));

/** Replace each `||spoiler||` outside code. */
function replace(text: string, to: (inner: string, at: number) => string): string {
	if (!text.includes('||')) return text;
	const code = codeRanges(text);
	return text.replace(WRITTEN, (all, inner: string, at: number) =>
		code.some(([start, end]) => at < end && at + all.length > start) ? all : to(inner, at)
	);
}

/**
 * Text and facets as they are saved: spoilers scrambled, each under a facet. A link, mention
 * or tag inside one is left out, because its target would give the words away.
 */
export function hideSpoilers<T>(text: string, facets: T[]): { text: string; facets: T[] } {
	const added: Facet[] = [];
	const hidden = replace(text, (inner, at) => {
		const byteStart = encoder.encode(text.slice(0, at + 2)).length;
		added.push({
			index: { byteStart, byteEnd: byteStart + encoder.encode(inner).length },
			features: [{ $type: SPOILER }]
		});
		return `||${rot18(inner)}||`;
	});
	const kept = facets.filter((facet) => {
		const index = (facet as Partial<Facet>)?.index;
		return !added.some(
			(spoiler) =>
				index && index.byteStart < spoiler.index.byteEnd && index.byteEnd > spoiler.index.byteStart
		);
	});
	return { text: hidden, facets: [...kept, ...(added as T[])] };
}

/**
 * Text ready for parsing: the words under each spoiler facet readable again and the bars
 * around them replaced by stand-ins, which `markSpoilers` turns into nodes. Its bytes line up with the
 * original's, so the record's facets apply to it unchanged.
 */
export function showSpoilers(text: string, facets: unknown): string {
	const ranges = (Array.isArray(facets) ? (facets as Partial<Facet>[]) : []).filter(
		(facet) =>
			Array.isArray(facet?.features) &&
			facet.features.some((feature) => feature?.$type === SPOILER) &&
			Number.isInteger(facet.index?.byteStart) &&
			Number.isInteger(facet.index?.byteEnd)
	) as Facet[];
	if (ranges.length) {
		// Only ASCII changes, each byte for one byte, so any byte range is safe to work on.
		const bytes = encoder.encode(text);
		const bar = (at: number) => bytes[at] === 124 && bytes[at + 1] === 124;
		for (const { index } of ranges) {
			const start = Math.max(0, index.byteStart);
			const end = Math.min(bytes.length, index.byteEnd);
			for (let at = start; at < end; at++) bytes[at] = rotate(bytes[at]);
			// The facet says where the spoiler is, whatever the words between the bars look like.
			if (start >= 2 && bar(start - 2) && bar(end)) {
				bytes[start - 2] = bytes[start - 1] = 1;
				bytes[end] = bytes[end + 1] = 2;
			}
		}
		text = new TextDecoder().decode(bytes);
	}
	return text;
}

const literal = (text: string) => text.replaceAll(OPEN, '||').replaceAll(CLOSE, '||');

/** Wrap what lies between the stand-ins in spoiler nodes; pieces of one spoiler share an id. */
export function markSpoilers(blocks: RichTextBlock[]): RichTextBlock[] {
	let id = 0;
	let open = false;
	const wrap = (node: RichTextInline): Inline =>
		open ? { type: 'spoiler', id, children: [node] } : node;
	const inlines = (nodes: RichTextInline[]): RichTextInline[] =>
		nodes.flatMap((node): Inline[] => {
			if (node.type === 'text') {
				const out: Inline[] = [];
				for (const piece of node.value.split(STAND_IN)) {
					if (piece === OPEN) {
						if (!open) id++;
						open = true;
					} else if (piece === CLOSE) open = false;
					else if (piece) out.push(wrap({ type: 'text', value: piece }));
				}
				return out;
			}
			// The parser can find code where the delimiters were replaced.
			if (node.type === 'code') return [wrap({ ...node, value: literal(node.value) })];
			if ('children' in node) return [{ ...node, children: inlines(node.children) }];
			return [wrap(node)];
		}) as RichTextInline[];
	const walk = (list: RichTextBlock[]): RichTextBlock[] =>
		list.map((block) => {
			// A spoiler is one line long, so none is open at the start of a block.
			open = false;
			if (block.type === 'paragraph' || block.type === 'heading')
				return { ...block, children: inlines(block.children) };
			if (block.type === 'blockquote' || block.type === 'footnoteDefinition')
				return { ...block, children: walk(block.children) };
			if (block.type === 'list') return { ...block, items: block.items.map(walk) };
			if (block.type === 'codeBlock') return { ...block, value: literal(block.value) };
			return block;
		});
	return walk(blocks);
}
