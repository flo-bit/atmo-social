<script lang="ts">
	import { parsePlainText, safeWebUrl, type RichTextInline } from '@atmo-dev/kit/richtext';
	import { localHref, profileHref } from '#lib/util/uri.js';

	let {
		text,
		facets,
		detect = false,
		class: className = ''
	}: {
		text: string;
		facets?: unknown;
		/** Detect links, mentions and tags in unfaceted text such as bios. */
		detect?: boolean;
		class?: string;
	} = $props();

	let inlines = $derived(
		parsePlainText(text, { facets, detectLinks: detect }).children.flatMap((block) =>
			'children' in block ? (block.children as RichTextInline[]) : []
		)
	);
	const link = 'action hover:underline';

	function plain(node: RichTextInline): string {
		if (node.type === 'text' || node.type === 'code') return node.value;
		if (node.type === 'break') return '\n';
		if (node.type === 'mention' || node.type === 'tag') return node.text;
		return node.children.map(plain).join('');
	}
</script>

<p class="wrap-anywhere whitespace-pre-wrap {className}">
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
</p>
