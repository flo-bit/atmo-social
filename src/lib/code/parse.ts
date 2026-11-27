/**
 * Markdown-style code in post text: `inline` spans and fenced blocks. Only balanced
 * delimiters count, so a stray backtick stays ordinary text.
 */
export type CodePart =
	| { type: 'text'; value: string; start: number; end: number }
	| { type: 'inline'; value: string }
	| { type: 'fence'; value: string; lang?: string };

// A multi-line fence, then a one-line triple (shown inline), then a single-backtick span.
const CODE = /```([^\n`]*)\n([\s\S]*?)\n?```|```([^\n`]+?)```|`([^`\n]+?)`/g;

export const hasCode = (text: string) => text.includes('`') && new RegExp(CODE.source).test(text);

/** Where the code is, as string indexes: `[start, end]` of each span or block. */
export const codeRanges = (text: string): [number, number][] =>
	text.includes('`')
		? [...text.matchAll(CODE)].map((match) => [match.index, match.index + match[0].length])
		: [];

/** Split text into prose and code. `start`/`end` are string indexes into the original. */
export function splitCode(text: string): CodePart[] {
	const parts: CodePart[] = [];
	let last = 0;
	for (const match of text.matchAll(CODE)) {
		const index = match.index;
		if (index > last)
			parts.push({ type: 'text', value: text.slice(last, index), start: last, end: index });
		if (match[2] !== undefined)
			parts.push({ type: 'fence', value: match[2], lang: match[1]?.trim() || undefined });
		else parts.push({ type: 'inline', value: match[3] ?? match[4] });
		last = index + match[0].length;
	}
	if (last < text.length)
		parts.push({ type: 'text', value: text.slice(last), start: last, end: text.length });
	return parts;
}

type Facet = { index: { byteStart: number; byteEnd: number }; features: unknown[] };
const encoder = new TextEncoder();

/**
 * Facets address the whole text in UTF-8 bytes. Return those that lie inside one slice of
 * it, re-based to the slice; anything overlapping code is dropped.
 */
export function facetsWithin(text: string, facets: unknown, start: number, end: number): Facet[] {
	if (!Array.isArray(facets)) return [];
	const byteStart = encoder.encode(text.slice(0, start)).length;
	const byteEnd = byteStart + encoder.encode(text.slice(start, end)).length;
	return (facets as Facet[])
		.filter(
			(f) =>
				typeof f?.index?.byteStart === 'number' &&
				f.index.byteStart >= byteStart &&
				f.index.byteEnd <= byteEnd
		)
		.map((f) => ({
			...f,
			index: { byteStart: f.index.byteStart - byteStart, byteEnd: f.index.byteEnd - byteStart }
		}));
}
