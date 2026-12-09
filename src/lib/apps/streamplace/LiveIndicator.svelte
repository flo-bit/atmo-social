<script lang="ts">
	import {
		formatCount,
		getLiveStreamsCached,
		getLivestream,
		type LivestreamView
	} from '@atmo-dev/kit/streamplace';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { appEnabled } from '../index.js';
	import { current } from './api.js';
	import { streamplace } from './index.js';
	import { channelHref, LIVESTREAM } from './links.js';
	import { listed, nodeSignal, streamVerdict, withTimeout } from './moderation.js';

	/** The node's live list stops here; past it a live account may be missing from it. */
	const LIST_LIMIT = 100;

	/**
	 * On a profile: a link to the account's channel while they are live. Asked only of accounts
	 * that have streamed (`collections`, from the profile page), and only once that is known.
	 */
	let { did, actor, collections }: { did: string; actor: string; collections?: string[] } =
		$props();

	let streams = $derived(!!collections?.includes(LIVESTREAM));
	// The profile page's own answer, cached: hidden or muted accounts get no Live link.
	let profile = $derived(query(...profileQuery(actor)));
	let shown = $derived(
		!!profile.data && listed(streamVerdict(current(profile.data), session.moderation))
	);
	let stream = $state.raw<LivestreamView>();
	$effect(() => {
		stream = undefined;
		if (!streams || !shown || !appEnabled(streamplace)) return;
		let alive = true;
		withTimeout(getLiveStreamsCached())
			.then(async (list) => {
				const found = list.find((entry) => entry.author.did === did);
				if (found || list.length < LIST_LIMIT) return found;
				// A full list may leave a live account out: their own record says whether it ended.
				const latest = await getLivestream(did, { signal: nodeSignal() });
				return latest && !latest.record.endedAt ? latest : undefined;
			})
			.then((found) => alive && (stream = found))
			.catch(() => {});
		return () => (alive = false);
	});
	let viewers = $derived(stream?.viewerCount?.count ?? 0);
</script>

{#if stream && shown}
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
		{#if viewers}<span class="shrink-0 text-xs muted tabular-nums">
				{formatCount(viewers)} watching
			</span>{/if}
	</a>
{/if}
