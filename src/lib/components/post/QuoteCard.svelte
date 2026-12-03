<script lang="ts">
	import { goto } from '$app/navigation';
	import { postUi, causeLabel } from '#lib/moderation.js';
	import { withoutEmbedLink } from '#lib/post-text.js';
	import { session } from '#lib/state/session.svelte.js';
	import { ago, displayName } from '#lib/util/format.js';
	import { postHref } from '#lib/util/uri.js';
	import UserAvatar from '../UserAvatar.svelte';
	import Text from '../Text.svelte';
	import Embed from './Embed.svelte';
	import { tilePointer } from '#lib/apps/tiles/index.js';

	// app.bsky.embed.record#viewRecord
	let { record }: { record: any } = $props();

	let href = $derived(postHref(record));
	let value = $derived(record.value ?? {});
	let body = $derived(withoutEmbedLink(value.text, value.facets, record.embeds?.[0]));
	// Moderation expects a post view; a quoted record has the same relevant fields.
	let asPost = $derived({ ...record, record: value, embed: record.embeds?.[0] });
	let ui = $derived(postUi(asPost, 'list', session.moderation));
	let media = $derived(postUi(asPost, 'media', session.moderation));
	let hidden = $derived(ui.blurs.length > 0 || ui.filters.length > 0);
	let revealed = $state(false);

	function open(event: MouseEvent) {
		if ((event.target as HTMLElement).closest('a,button,video,[data-no-nav]')) return;
		if (getSelection()?.toString()) return;
		event.stopPropagation();
		if (event.metaKey || event.ctrlKey) window.open(href, '_blank');
		else void goto(href);
	}
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div
	data-quote
	style="--bleed-l: 0px; --bleed-r: 0px"
	class="cursor-pointer rounded-ui border line p-3 hover:recess"
	onclick={open}
>
	{#if hidden && !revealed}
		<div class="flex items-center justify-between gap-3">
			<span class="text-sm muted">{causeLabel(ui.blurs[0] ?? ui.filters[0])}</span>
			{#if !ui.noOverride}
				<button
					type="button"
					class="cursor-pointer text-sm font-medium action"
					onclick={() => (revealed = true)}>Show</button
				>
			{/if}
		</div>
	{:else}
		<div class="flex min-w-0 items-center gap-2 text-sm">
			<UserAvatar profile={record.author} size={18} link={false} />
			<a {href} class="min-w-0 truncate">
				<span class="font-medium">{displayName(record.author)}</span>
				<span class="muted">@{record.author.handle}</span>
			</a>
			<span class="shrink-0 muted">· {ago(value.createdAt ?? record.indexedAt)}</span>
		</div>
		{#if body.text}
			<Text text={body.text} facets={body.facets} markdown class="mt-1 text-sm leading-snug" />
		{/if}
		{#if record.embeds?.[0]}
			<div class="mt-2">
				<Embed
					embed={record.embeds[0]}
					tile={tilePointer(value)}
					nested
					blurMedia={media.blurs.length > 0}
					blurLabel={causeLabel(media.blurs[0])}
					noOverride={media.noOverride}
				/>
			</div>
		{/if}
	{/if}
</div>
