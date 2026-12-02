<script lang="ts">
	import { formatCount, type LivestreamView } from '@atmo-dev/kit/streamplace';
	import { appEnabled } from '../index.js';
	import { isLive } from './api.js';
	import { streamplace } from './index.js';
	import { channelHref } from './links.js';

	/** On a profile: a link to the account's channel while they are live. */
	let { did, actor }: { did: string; actor: string } = $props();

	let stream = $state.raw<LivestreamView>();
	$effect(() => {
		stream = undefined;
		if (!appEnabled(streamplace)) return;
		let current = true;
		isLive(did)
			.then((found) => current && (stream = found))
			.catch(() => {});
		return () => (current = false);
	});
	let viewers = $derived(stream?.viewerCount?.count ?? 0);
</script>

{#if stream}
	<a
		href={channelHref(actor)}
		class="mx-4 mb-3 flex items-center gap-2 rounded-ui border line px-3 py-2 text-sm hover:recess"
	>
		<span class="relative flex size-2 shrink-0" aria-hidden="true">
			<span
				class="absolute inset-0 animate-ping rounded-full bg-accent-500 opacity-60 motion-reduce:animate-none"
			></span>
			<span class="relative size-2 rounded-full bg-accent-500"></span>
		</span>
		<span class="font-medium action">Live</span>
		<span class="min-w-0 flex-1 truncate muted">{stream.record.title}</span>
		{#if viewers}<span class="shrink-0 text-xs muted tabular-nums"
				>{formatCount(viewers)} watching</span
			>{/if}
	</a>
{/if}
