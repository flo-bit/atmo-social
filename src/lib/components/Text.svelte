<script lang="ts">
	import type { Snippet } from 'svelte';
	import { parsePlainText, safeWebUrl, type RichTextInline } from '@atmo-dev/kit/richtext';
	import { facetsWithin, hasCode, splitCode } from '#lib/code/parse.js';
	import { localHref, profileHref } from '#lib/util/uri.js';
	import CodeBlock from './CodeBlock.svelte';

	let {
		text,
		facets,
		detect = false,
		code = true,
		blocks = true,
		note,
		class: className = ''
	}: {
		text: string;
		facets?: unknown;
		/** Detect links, mentions and tags in unfaceted text such as bios. */
		detect?: boolean;
		/** Render `inline code` and fenced blocks. */
		code?: boolean;
		/** Fenced blocks as highlighted blocks; off where the text is clamped to a few lines. */
		blocks?: boolean;
		/** A quiet remark set after the last word, such as a thread position. */
		note?: Snippet;
		class?: string;
	} = $props();

	const parse = (value: string, valueFacets: unknown): RichTextInline[] =>
		parsePlainText(value, { facets: valueFacets, detectLinks: detect }).children.flatMap((block) =>
			'children' in block ? (block.children as RichTextInline[]) : []
		);
	let inlines = $derived(parse(text, facets));

	type Inline = { type: 'code'; value: string } | { type: 'prose'; inlines: RichTextInline[] };
	type Group = { type: 'fence'; value: string; lang?: string } | { type: 'p'; parts: Inline[] };
	/** Paragraphs and code blocks, when the text contains code; otherwise undefined. */
	let groups = $derived.by((): Group[] | undefined => {
		if (!code || !hasCode(text)) return;
		const out: Group[] = [];
		const paragraph = () => {
			const last = out[out.length - 1];
			if (last?.type === 'p') return last;
			const next: Group = { type: 'p', parts: [] };
			out.push(next);
			return next;
		};
		const parts = splitCode(text);
		parts.forEach((part, index) => {
			if (part.type === 'fence' && blocks) return void out.push(part);
			if (part.type !== 'text')
				return void paragraph().parts.push({ type: 'code', value: part.value });
			// Blank lines around a block are already expressed by the block itself.
			let { value, start, end } = part;
			if (blocks && parts[index - 1]?.type === 'fence') {
				const trimmed = value.replace(/^\n+/, '');
				start += value.length - trimmed.length;
				value = trimmed;
			}
			if (blocks && parts[index + 1]?.type === 'fence') {
				const trimmed = value.replace(/\n+$/, '');
				end -= value.length - trimmed.length;
				value = trimmed;
			}
			if (value)
				paragraph().parts.push({
					type: 'prose',
					inlines: parse(value, facetsWithin(text, facets, start, end))
				});
		});
		return out;
	});
	const inlineCode = 'rounded bg-base-200 px-1 py-0.5 font-mono text-[0.9em] dark:bg-base-800';
	const link = 'action hover:underline';

	function plain(node: RichTextInline): string {
		if (node.type === 'text' || node.type === 'code' || node.type === 'math') return node.value;
		if (node.type === 'break') return '\n';
		if (node.type === 'mention' || node.type === 'tag') return node.text;
		// Article Markdown only; post text never has one.
		if (node.type === 'footnoteReference') return '';
		return node.children.map(plain).join('');
	}
</script>

{#snippet prose(inlines: RichTextInline[])}
	{#each inlines as node, index (index)}
		{#if node.type === 'mention'}<a href={profileHref(node.actor)} class={link}>{node.text}</a>
		{:else if node.type === 'tag'}<a href="/hashtag/{encodeURIComponent(node.tag)}" class={link}
				>{node.text}</a
			>
		{:else if node.type === 'link'}
			{@const url = safeWebUrl(node.url)}
			{@const local = url ? localHref(url) : undefined}
			{#if local}<a href={local} class={link}>{plain(node)}</a>
			{:else if url}<a
					href={url}
					target="_blank"
					rel="noopener noreferrer nofollow ugc"
					class={link}>{plain(node)}</a
				>
			{:else}{plain(node)}{/if}
		{:else}{plain(node)}{/if}
	{/each}
{/snippet}

{#if groups}
	<div class="grid gap-2 {className}">
		{#each groups as group, index (index)}
			{#if group.type === 'fence'}
				<CodeBlock code={group.value} language={group.lang} />
			{:else}
				<p class="wrap-anywhere whitespace-pre-wrap">
					{#each group.parts as part, at (at)}{#if part.type === 'code'}<code class={inlineCode}
								>{part.value}</code
							>{:else}{@render prose(
								part.inlines
							)}{/if}{/each}{#if index === groups.length - 1}{@render note?.()}{/if}
				</p>
			{/if}
		{/each}
		{#if note && groups.at(-1)?.type === 'fence'}<p>{@render note()}</p>{/if}
	</div>
{:else}
	<p class="wrap-anywhere whitespace-pre-wrap {className}">
		{@render prose(inlines)}{@render note?.()}
	</p>
{/if}
