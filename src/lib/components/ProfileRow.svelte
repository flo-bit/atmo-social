<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Badge } from '@atmo-dev/kit';
	import { seedProfile } from '#lib/prefetch.js';
	import type { Profile } from '#lib/types.js';
	import { displayName } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';
	import FollowButton from './FollowButton.svelte';
	import UserAvatar from './UserAvatar.svelte';

	let {
		profile,
		bio = true,
		action
	}: {
		profile: Profile;
		bio?: boolean;
		/** Replaces the follow button. */
		action?: Snippet;
	} = $props();
	let description = $derived(profile.description);
	$effect(() => seedProfile(profile));
</script>

<div class="flex gap-3 border-b line px-4 py-3">
	<UserAvatar {profile} />
	<div class="min-w-0 flex-1">
		<div class="flex items-center gap-3">
			<a href={profileHref(profile)} class="min-w-0 flex-1">
				<span class="block truncate text-[15px] leading-snug font-semibold hover:underline"
					>{displayName(profile)}</span
				>
				<span class="flex items-center gap-2 text-sm muted">
					<span class="truncate">@{profile.handle}</span>
					{#if profile.viewer?.followedBy}<Badge class="shrink-0">Follows you</Badge>{/if}
				</span>
			</a>
			{#if action}{@render action()}{:else}<FollowButton {profile} />{/if}
		</div>
		{#if bio && description}
			<p class="mt-1 line-clamp-2 text-sm leading-snug wrap-anywhere">{description}</p>
		{/if}
	</div>
</div>
