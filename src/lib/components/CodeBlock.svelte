<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import { Check, Copy } from '@sketchyicons/svelte';
	import { highlight, plainLines, type Line } from '#lib/code/highlight.js';

	let {
		code,
		language,
		title,
		maxLines,
		class: className = ''
	}: {
		code: string;
		/** Language name or file extension; guessed when omitted. */
		language?: string;
		/** Shown in the header, e.g. a filename. */
		title?: string;
		/** Show only the first lines, with a button to reveal the rest. */
		maxLines?: number;
		class?: string;
	} = $props();

	// Plain text first, colors once the highlighter has loaded; the layout does not change.
	let colored = $state.raw<{ code: string; lines: Line[] } | null>(null);
	$effect(() => {
		const source = code;
		let cancelled = false;
		void highlight(source, language)
			.then((lines) => !cancelled && (colored = { code: source, lines }))
			.catch(() => {});
		return () => {
			cancelled = true;
		};
	});
	let lines = $derived(colored?.code === code ? colored.lines : plainLines(code));
	let expanded = $state(false);
	let long = $derived(!!maxLines && lines.length > maxLines);
	let shown = $derived(long && !expanded ? lines.slice(0, maxLines) : lines);
	let hidden = $derived(lines.length - shown.length);

	const newline = '\n';
	let copied = $state(false);
	async function copy() {
		try {
			await navigator.clipboard.writeText(code);
			copied = true;
			setTimeout(() => (copied = false), 1500);
		} catch {
			/* clipboard unavailable */
		}
	}
</script>

<div data-no-nav class="code overflow-hidden rounded-ui border line recess {className}">
	<div class="flex items-center gap-2 border-b line py-1 pr-1 pl-3">
		<span class="min-w-0 flex-1 truncate font-mono text-xs muted"
			>{title ?? language ?? 'code'}</span
		>
		<button
			type="button"
			class="grid size-7 cursor-pointer place-items-center rounded-md muted hover:text-base-950 dark:hover:text-base-50"
			aria-label={copied ? 'Copied' : 'Copy code'}
			onclick={copy}
		>
			<Icon img={copied ? Check : Copy} size={15} />
		</button>
	</div>
	<pre class="overflow-x-auto px-3 py-2.5 font-mono text-[13px] leading-[1.55]"><code
			>{#each shown as line, index (index)}{#each line as span, at (at)}{#if span.scope}<span
							class="hl-{span.scope.split('.')[0]}">{span.value}</span
						>{:else}{span.value}{/if}{/each}{newline}{/each}</code
		></pre>
	{#if long}
		<button
			type="button"
			class="block w-full cursor-pointer border-t line px-3 py-1.5 text-left text-xs action hover:underline"
			aria-expanded={expanded}
			onclick={() => (expanded = !expanded)}
		>
			{expanded ? 'Show less' : `Show ${hidden} more ${hidden === 1 ? 'line' : 'lines'}`}
		</button>
	{/if}
</div>

<style>
	/* A small, calm palette: each color is used for one family of tokens. */
	.code {
		--hl-comment: light-dark(var(--base-500), var(--base-500));
		--hl-keyword: light-dark(#8250df, #c4a7ff);
		--hl-string: light-dark(#0a7d4f, #7ee0b0);
		--hl-number: light-dark(#b3541e, #ffb86b);
		--hl-name: light-dark(#0b62c4, #7cc4ff);
	}
	.code :global(.hl-comment),
	.code :global(.hl-quote),
	.code :global(.hl-meta) {
		color: var(--hl-comment);
		font-style: italic;
	}
	.code :global(.hl-keyword),
	.code :global(.hl-selector-tag),
	.code :global(.hl-tag),
	.code :global(.hl-doctag),
	.code :global(.hl-deletion) {
		color: var(--hl-keyword);
	}
	.code :global(.hl-string),
	.code :global(.hl-regexp),
	.code :global(.hl-addition),
	.code :global(.hl-symbol),
	.code :global(.hl-template-tag) {
		color: var(--hl-string);
	}
	.code :global(.hl-number),
	.code :global(.hl-literal),
	.code :global(.hl-built_in),
	.code :global(.hl-type),
	.code :global(.hl-variable),
	.code :global(.hl-template-variable) {
		color: var(--hl-number);
	}
	.code :global(.hl-title),
	.code :global(.hl-name),
	.code :global(.hl-attr),
	.code :global(.hl-attribute),
	.code :global(.hl-property),
	.code :global(.hl-section),
	.code :global(.hl-selector-class),
	.code :global(.hl-selector-id),
	.code :global(.hl-link) {
		color: var(--hl-name);
	}
</style>
