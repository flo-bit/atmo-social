<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { toggleBlock, toggleFollow } from '#lib/actions.js';
	import type { Profile } from '#lib/types.js';
	import { session } from '#lib/state/session.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';

	let {
		profile,
		size = 'sm'
	}: {
		profile: Profile;
		size?: 'sm' | 'md';
	} = $props();
	let shadow = $derived(profileState(profile));
</script>

{#if profile.did !== session.did && !shadow.blockedBy}
	{#if shadow.blocking}
		<Button {size} variant="secondary" onclick={() => toggleBlock(profile)}>Unblock</Button>
	{:else}
		<Button
			{size}
			variant={shadow.following ? 'secondary' : 'primary'}
			aria-pressed={!!shadow.following}
			onclick={() => toggleFollow(profile)}
		>
			{shadow.following ? 'Following' : shadow.followedBy ? 'Follow back' : 'Follow'}
		</Button>
	{/if}
{/if}
