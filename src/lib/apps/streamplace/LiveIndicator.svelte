<script lang="ts">
	import { formatCount, getLivestream, type LivestreamView } from '@atmo-dev/kit/streamplace';
	import { appEnabled } from '../index.js';
	import { isLive } from './api.js';
	import { streamplace } from './index.js';
	import { channelHref, LIVESTREAM } from './links.js';
	import { nodeSignal } from './moderation.js';

	/**
	 * On a profile: a link to the account's channel while they are live. Asked only of accounts
	 * that have streamed (`collections`, from the profile page), and only once that is known.
	 */
	let { did, actor, collections }: { did: string; actor: string; collections?: string[] } =
		$props();

	let streams = $derived(!!collections?.includes(LIVESTREAM));
	let stream = $state.raw<LivestreamView>();
	$effect(() => {
		stream = undefined;
		if (!streams || !appEnabled(streamplace)) return;
		let current = true;
		isLive(did)
			.then(async (found) => {
				if (found) return found;
				// The live list stops at 100; past that a stream that has not ended may still be on.
				const latest = await getLivestream(did, { signal: nodeSignal() });
				const recent =
					latest?.record.lastSeenAt &&
					Date.now() - Date.parse(latest.record.lastSeenAt) < 5 * 60_000;
				return latest && !latest.record.endedAt && recent ? latest : undefined;
			})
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
