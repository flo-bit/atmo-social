<script lang="ts">
	import { Icon, IconButton } from '@atmo-dev/kit';
	import { Bell, BellRing } from '@sketchyicons/svelte';
	import { setActivitySubscription } from '#lib/actions.js';
	import Menu from '#lib/components/Menu.svelte';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import type { Profile } from '#lib/types.js';

	// The bell: be told of an account's posts, of its replies too, or of neither.
	let { profile }: { profile: Profile } = $props();
	let activity = $derived(profileState(profile).activity);
	let on = $derived(activity.post || activity.reply);
	const choices = [
		{ label: 'Posts', post: true, reply: false },
		{ label: 'Posts and replies', post: true, reply: true },
		{ label: 'Off', post: false, reply: false }
	];
</script>

<Menu
	label="Notify me of"
	items={choices.map(({ label, post, reply }) => ({
		label,
		checked: activity.post === post && activity.reply === reply,
		onselect: () => setActivitySubscription(profile, { post, reply })
	}))}
>
	{#snippet trigger({ props })}
		<IconButton
			{...props}
			label={on ? 'Post notifications on' : 'Post notifications'}
			size="sm"
			variant="secondary"
			class={on ? 'action' : ''}
		>
			<Icon img={on ? BellRing : Bell} size={17} />
		</IconButton>
	{/snippet}
</Menu>
