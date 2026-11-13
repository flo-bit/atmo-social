/**
 * Syntax highlighting with highlight.js grammars (through lowlight). The library is only
 * downloaded the first time some code is shown.
 */
export type Span = { scope?: string; value: string };
export type Line = Span[];

const EXTENSIONS: Record<string, string> = {
	ts: 'typescript',
	tsx: 'typescript',
	mts: 'typescript',
	cts: 'typescript',
	js: 'javascript',
	jsx: 'javascript',
	mjs: 'javascript',
	cjs: 'javascript',
	py: 'python',
	rb: 'ruby',
	go: 'go',
	rs: 'rust',
	java: 'java',
	c: 'c',
	h: 'c',
	cpp: 'cpp',
	cc: 'cpp',
	cxx: 'cpp',
	hpp: 'cpp',
	cs: 'csharp',
	kt: 'kotlin',
	kts: 'kotlin',
	swift: 'swift',
	php: 'php',
	css: 'css',
	scss: 'scss',
	less: 'less',
	html: 'xml',
	htm: 'xml',
	xml: 'xml',
	svg: 'xml',
	svelte: 'xml',
	vue: 'xml',
	json: 'json',
	yml: 'yaml',
	yaml: 'yaml',
	toml: 'ini',
	ini: 'ini',
	sql: 'sql',
	md: 'markdown',
	markdown: 'markdown',
	sh: 'bash',
	bash: 'bash',
	zsh: 'bash',
	lua: 'lua',
	r: 'r',
	pl: 'perl',
	diff: 'diff',
	patch: 'diff',
	graphql: 'graphql',
	gql: 'graphql'
};

export function languageFromFilename(filename?: string): string | undefined {
	const extension = filename?.split('.').pop()?.toLowerCase();
	return extension ? EXTENSIONS[extension] : undefined;
}

type Node = {
	type: string;
	value?: string;
	properties?: { className?: string[] };
	children?: Node[];
};
let engine: Promise<{
	registered(name: string): boolean;
	highlight(language: string, code: string): Node;
	highlightAuto(code: string): Node;
}> | null = null;

const load = () =>
	(engine ??= import('lowlight').then(({ common, createLowlight }) => createLowlight(common)));

/** One entry per source line, each a run of spans tagged with a highlight.js scope. */
export async function highlight(code: string, language?: string): Promise<Line[]> {
	const lowlight = await load();
	const name = language?.toLowerCase();
	const known = name && (lowlight.registered(name) ? name : EXTENSIONS[name]);
	const tree =
		known && lowlight.registered(known)
			? lowlight.highlight(known, code)
			: // Guessing is unreliable and slow on long text.
				code.length < 4000
				? lowlight.highlightAuto(code)
				: { type: 'root', children: [{ type: 'text', value: code }] };

	const lines: Line[] = [[]];
	const walk = (node: Node, scope?: string) => {
		if (node.type === 'text') {
			const pieces = (node.value ?? '').split('\n');
			pieces.forEach((piece, index) => {
				if (index) lines.push([]);
				if (piece) lines[lines.length - 1].push({ scope, value: piece });
			});
			return;
		}
		const own = node.properties?.className?.find((c) => c.startsWith('hljs-'))?.slice(5);
		for (const child of node.children ?? []) walk(child, own ?? scope);
	};
	walk(tree);
	return lines;
}

export const plainLines = (code: string): Line[] =>
	code.split('\n').map((value) => (value ? [{ value }] : []));
