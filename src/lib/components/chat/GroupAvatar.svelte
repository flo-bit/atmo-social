<script lang="ts">
	import UserAvatar from '../UserAvatar.svelte';

	// A conversation's picture: the other person, or two members of a group overlapped.
	let {
		members,
		group = false,
		size = 46
	}: {
		members: { did: string; handle: string; displayName?: string; avatar?: string }[];
		group?: boolean;
		size?: number;
	} = $props();
	let small = $derived(Math.round(size * 0.68));
</script>

{#if group && members.length > 1}
	<span class="relative block shrink-0" style:width="{size}px" style:height="{size}px">
		<span class="absolute top-0 left-0">
			<UserAvatar profile={members[0]} size={small} link={false} />
		</span>
		<span class="absolute right-0 bottom-0 rounded-full ring-2 ring-(--page,transparent)">
			<UserAvatar profile={members[1]} size={small} link={false} />
		</span>
	</span>
{:else if members[0]}
	<UserAvatar profile={members[0]} {size} link={false} />
{/if}
