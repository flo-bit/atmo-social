<script lang="ts">
	import { query } from '#lib/state/query.svelte.js';
	import { channelState } from './api.js';
	import ChannelView from './ChannelView.svelte';
	import Spinner from '#lib/components/Spinner.svelte';

	/** Reads the channel once the page's gate lets it through: nothing is asked before. */
	let {
		profile
	}: { profile: { did: string; handle: string; displayName?: string; avatar?: string } } = $props();

	let channel = $derived(
		query(`streamplace:channel:${profile.did}`, () => channelState(profile.did))
	);
	// A cached answer says who streamed, but only a fresh one whether they still are.
	let live = $derived(
		channel.data && Date.now() - channel.data.at < 30_000 ? channel.data.live : undefined
	);
</script>

{#if channel.data}
	{#key profile.did}
		<ChannelView did={profile.did} {profile} {live} stream={channel.data.stream} />
	{/key}
{:else}
	<Spinner class="pt-24" />
{/if}
