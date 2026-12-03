import {
	buildRenderTree,
	type BlockNode,
	type StandardSiteDocument
} from '@standard-reader/renderer-core';
import {
	articleCodeKey,
	articleMathKey,
	parseArticleText,
	type Article
} from '@atmo-dev/kit/articles-data';
import type { RichTextDocument } from '@atmo-dev/kit/richtext';
import { dimensions, imageKey, intrinsic, type Dimensions } from './images.js';
import { ELSEWHERE_ONLY } from './left-out.js';
import { readableElsewhere } from './records.js';

// The text of a post as the reader shows it. atmo.blog prepares the same on its server
// (`src/lib/server/rendered.ts`, `external.ts`); here it is done in the browser, and the
// highlighter and the formula renderer are only downloaded by posts that need them.

/** Names other editors give languages (Leaflet's are Shiki's), as highlight.js knows them. */
const ALIASES: Record<string, string> = {
	shellscript: 'bash',
	'ts-tags': 'typescript',
	jsonc: 'json',
	json5: 'json',
	jsx: 'javascript',
	tsx: 'typescript',
	docker: 'dockerfile',
	html: 'xml',
	svelte: 'xml',
	vue: 'xml'
};

type Hast = {
	type: string;
	value?: string;
	properties?: { className?: string[] };
	children?: Hast[];
};
const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
/** A highlighter's tree as markup: escaped text in `<span class="hljs-…">`, nothing else. */
export function hastMarkup(node: Hast): string {
	if (node.type === 'text') return escape(node.value ?? '');
	const inner = (node.children ?? []).map(hastMarkup).join('');
	if (node.type !== 'element') return inner;
	const classes = (node.properties?.className ?? []).filter((name) => /^[\w-]+$/.test(name));
	return `<span class="${classes.join(' ')}">${inner}</span>`;
}

let lowlight: Promise<{
	registered(name: string): boolean;
	highlight(language: string, code: string): Hast;
}> | null = null;

/** One code block as highlight.js markup; nothing for an unknown language or a huge block. */
export async function highlightMarkup(value: string, lang: string): Promise<string | undefined> {
	if (value.length >= 50_000) return undefined;
	const name = lang.toLowerCase();
	const language = ALIASES[name] ?? name;
	try {
		const engine = await (lowlight ??= import('lowlight').then(({ common, createLowlight }) =>
			createLowlight(common)
		));
		if (!engine.registered(language)) return undefined;
		return hastMarkup(engine.highlight(language, value));
	} catch {
		// Shown without highlighting.
		lowlight = null;
		return undefined;
	}
}

/** The largest length, in em, a rendered formula may ask for. Large matrices stay well under. */
export const MAX_FORMULA_EM = 200;

/**
 * Whether rendered formula markup asks for more room than any formula needs. KaTeX's
 * `maxSize` caps the lengths an author writes, but only upwards: a negative one
 * (`\hspace{-90000em}`, `\raisebox{-9000em}{…}`) goes through as written. Only lengths in
 * `style` attributes are an author's to set; the pictures KaTeX draws roots, arrows and
 * braces with are 400em wide by its own design, and its copy of the source is not drawn.
 */
export function oversized(markup: string): boolean {
	for (const [, style] of markup.matchAll(/style="([^"]*)"/g))
		for (const [, length] of style.matchAll(/(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)em/gi))
			if (!(Math.abs(Number(length)) <= MAX_FORMULA_EM)) return true;
	return false;
}

/** One formula as KaTeX markup; nothing when it cannot be rendered, or asks for too much room. */
export async function texMarkup(value: string, display: boolean): Promise<string | undefined> {
	try {
		const { default: katex } = await import('katex');
		const markup = katex.renderToString(value, {
			displayMode: display,
			throwOnError: false,
			strict: 'ignore',
			trust: false,
			maxExpand: 1000,
			maxSize: 20
		});
		// Shown as its source.
		return oversized(markup) ? undefined : markup;
	} catch {
		// Shown as its source.
		return undefined;
	}
}

type Code = { value: string; lang: string };
type Formula = { value: string; display: boolean; key: string };

async function render(codes: Code[], formulas: Formula[]) {
	const code: Record<string, string> = {};
	const math: Record<string, string> = {};
	await Promise.all([
		...codes.slice(0, 200).map(async ({ value, lang }) => {
			const markup = await highlightMarkup(value, lang);
			if (markup) code[articleCodeKey(value, lang)] = markup;
		}),
		...formulas.slice(0, 500).map(async ({ value, display, key }) => {
			if (value.length > 5000) return;
			const markup = await texMarkup(value, display);
			if (markup) math[key] = markup;
		})
	]);
	return { code, math };
}

/** The code blocks and formulas of a Markdown document, wherever a block can be. */
export function collect(document: RichTextDocument) {
	const codes: Code[] = [];
	const formulas = new Map<string, Formula>();
	type Node = { type?: unknown; value?: unknown; lang?: unknown } & Record<string, unknown>;
	// Formulas on their own lines are blocks; those in a line sit among inline nodes.
	const walk = (value: unknown, block: boolean, depth: number) => {
		if (depth > 40 || value === null || typeof value !== 'object') return;
		if (Array.isArray(value)) return value.forEach((item) => walk(item, block, depth + 1));
		const node = value as Node;
		if (node.type === 'codeBlock' && typeof node.value === 'string') {
			if (typeof node.lang === 'string' && node.lang)
				codes.push({ value: node.value, lang: node.lang });
			return;
		}
		if (node.type === 'math' && typeof node.value === 'string') {
			const key = articleMathKey(node.value, block);
			formulas.set(key, { value: node.value, display: block, key });
			return;
		}
		const inline = node.type === 'paragraph' || node.type === 'heading' || !block;
		walk(node.children, !inline, depth + 1);
		walk(node.items, true, depth + 1);
		walk(node.rows, false, depth + 1);
	};
	walk(document.children, true, 0);
	return { codes, formulas: [...formulas.values()] };
}

export type MarkdownBody = {
	kind: 'markdown';
	content: RichTextDocument;
	/** Code blocks as highlight.js markup, by `articleCodeKey`. */
	code: Record<string, string>;
	/** Formulas as KaTeX markup, by `articleMathKey`. */
	math: Record<string, string>;
	/** CIDs of the images the record holds: only those load from the author's account. */
	images: string[];
};

/** A post written on atmo.blog: its Markdown, parsed as atmo.blog parses it. */
export async function markdownBody(article: Article): Promise<MarkdownBody> {
	const content = parseArticleText(article.text);
	const { codes, formulas } = collect(content);
	return {
		kind: 'markdown',
		content,
		...(await render(codes, formulas)),
		images: article.images.map((image) => image.ref.$link)
	};
}

export type ExternalBody = {
	kind: 'external';
	/** For the renderer, which reads the content again when drawing it. */
	document: StandardSiteDocument;
	/** Some of the post is not shown here. */
	incomplete: boolean;
	/** Formulas as KaTeX markup, by their source. */
	math: Record<string, string>;
	/** Code blocks as highlight.js markup, by `articleCodeKey`. */
	code: Record<string, string>;
	/** The size of each image the record gives one for, by `imageKey`. */
	sizes: Record<string, Dimensions>;
	/** Uploaded images (CIDs) without a size in pixels, in the order they are shown. */
	unsized: string[];
	/** The first image, when it is among the first few blocks: it is seen first. */
	lead?: string;
};

type ImageLike = { src: string; source?: { aspectRatio?: unknown } };
const BLOB_IMAGE = /^https:\/\/cdn\.bsky\.app\//;

/** What of a post made elsewhere can be shown: read by standard-reader's renderer. */
export function externalParts(record: unknown, did: string, description?: string) {
	if (!readableElsewhere(record)) return null;
	const document: StandardSiteDocument = {
		content: (record as { content?: unknown }).content,
		authorDid: did,
		description: description ?? null
	};
	let tree;
	try {
		tree = buildRenderTree(document);
	} catch {
		return null;
	}
	if (!tree) return null;

	let shown = 0;
	let missing = 0;
	const codes: Code[] = [];
	const formulas = new Map<string, Formula>();
	const sizes: Record<string, Dimensions> = {};
	const unsized: string[] = [];
	const image = ({ src, source }: ImageLike) => {
		const key = imageKey(src);
		if (Object.hasOwn(sizes, key)) return;
		// The record's own numbers: the renderer's `aspectRatio` falls back to 16:9 when it has none.
		const size = intrinsic(dimensions(source?.aspectRatio));
		if (size) sizes[key] = size;
		// Uploaded images are measured when the record gives no size, or only proportions.
		const real = size && size.width === dimensions(source?.aspectRatio)?.width;
		if (!real && BLOB_IMAGE.test(src) && key !== src && !unsized.includes(key)) unsized.push(key);
	};
	const walk = (nodes: BlockNode[], depth: number) => {
		if (depth > 40) return;
		for (const node of nodes) {
			if (ELSEWHERE_ONLY.has(node.type)) missing++;
			else if (node.type !== 'leaflet.pageEmbed') shown++;
			if (node.type === 'image') image(node);
			else if (node.type === 'imageGrid' || node.type === 'imageCarousel')
				node.images.forEach(image);
			else if (node.type === 'imageDiff') [node.before, node.after].forEach(image);
			else if (node.type === 'code' && node.language)
				codes.push({ value: node.code, lang: node.language });
			else if (node.type === 'math')
				formulas.set(node.tex, { value: node.tex, display: true, key: node.tex });
			else if (node.type === 'leaflet.pageEmbed') walk(node.children, depth + 1);
			else if (node.type === 'bulletList' || node.type === 'orderedList')
				for (const item of node.items) walk(item.children, depth + 1);
		}
	};
	walk(tree.children, 0);
	let lead: string | undefined;
	for (const node of tree.children.slice(0, 3)) {
		lead =
			node.type === 'image'
				? node.src
				: node.type === 'imageGrid' || node.type === 'imageCarousel'
					? node.images[0]?.src
					: undefined;
		if (lead) break;
	}
	if (!shown) return null;
	return {
		document,
		incomplete: missing > 0,
		sizes,
		unsized,
		lead,
		codes,
		formulas: [...formulas.values()]
	};
}

/** The text of a post made elsewhere, when there is anything of it to show here. */
export async function externalBody(
	record: unknown,
	did: string,
	description?: string
): Promise<ExternalBody | null> {
	const parts = externalParts(record, did, description);
	if (!parts) return null;
	const { codes, formulas, ...rest } = parts;
	return { kind: 'external', ...rest, ...(await render(codes, formulas)) };
}

export type Body = MarkdownBody | ExternalBody;
