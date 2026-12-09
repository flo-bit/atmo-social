<script lang="ts">
	import { avatarThumb } from '#lib/util/avatar.js';
	import { Avatar } from '@atmo-dev/kit';
	import { profileUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { profileHref } from '#lib/util/uri.js';

	let {
		profile,
		size = 42,
		link = true,
		class: className = ''
	}: {
		profile: { did: string; handle: string; displayName?: string; avatar?: string };
		size?: number;
		link?: boolean;
		class?: string;
	} = $props();
	// Labeled avatars fall back to the generated placeholder.
	let hidden = $derived(profileUi(profile, 'media', session.moderation).blurs.length > 0);
	let name = $derived(profile.displayName || profile.handle);
</script>

{#if link}
	<a
		href={profileHref(profile)}
		aria-label="{name}'s profile"
		class="block shrink-0 rounded-full {className}"
	>
		<Avatar {name} src={hidden ? undefined : avatarThumb(profile.avatar)} {size} />
	</a>
{:else}
	<Avatar
		{name}
		src={hidden ? undefined : avatarThumb(profile.avatar)}
		{size}
		class="shrink-0 {className}"
	/>
{/if}
