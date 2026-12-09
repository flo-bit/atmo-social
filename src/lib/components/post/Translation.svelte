<script lang="ts">
	import { untrack } from 'svelte';
	import { canTranslate, googleTranslate } from '#lib/translation/browser.js';
	import {
		detect,
		offer,
		showOriginal,
		targetLanguage,
		translate,
		translation,
		type Source
	} from '#lib/translation/state.svelte.js';
	import { languageName } from '#lib/util/languages.js';

	// The line under a post in another language: Translate, and once translated, where from and
	// the way back. Without a translator in the browser, Translate opens Google Translate.
	let { post, class: className = '' }: { post: Source; class?: string } = $props();

	$effect(() => {
		const source = post;
		untrack(() => detect(source));
	});
	let from = $derived(offer(post));
	let known = $derived(translation(post));
	let google = $derived(googleTranslate(post.text.text, targetLanguage()));
	const quiet = 'cursor-pointer hover-action';
</script>

{#if from}
	<p data-no-nav class="text-[13px] muted {className}" aria-live="polite">
		{#if known?.shown && known.status === 'working'}
			<span class="animate-pulse motion-reduce:animate-none">Translating…</span>
		{:else if known?.shown && known.status === 'done'}
			Translated from {languageName(known.from)}
			<span aria-hidden="true">·</span>
			<button type="button" class={quiet} onclick={() => showOriginal(post)}>Show original</button>
		{:else if canTranslate() && known?.status !== 'failed'}
			<button type="button" class={quiet} onclick={() => translate(post, from!)}>Translate</button>
		{:else}
			<a href={google} target="_blank" rel="noopener noreferrer" class={quiet}>
				Translate{known?.status === 'failed' ? ' with Google' : ''}
			</a>
		{/if}
	</p>
{/if}
