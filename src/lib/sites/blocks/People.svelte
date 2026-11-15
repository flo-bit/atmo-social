<script lang="ts">
	import type { AppBskyActorDefs } from '@atcute/bluesky';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { displayName } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';

	let { profiles }: { profiles: AppBskyActorDefs.ProfileViewDetailed[] } = $props();
</script>

<ul class="grid grid-cols-2 gap-2 sm:grid-cols-3">
	{#each profiles as profile (profile.did)}
		<li>
			<a
				href={profileHref(profile)}
				class="flex h-full items-center gap-3 rounded-ui border line p-3 hover:bg-base-100/60 dark:hover:bg-base-900/40"
			>
				<UserAvatar {profile} link={false} />
				<span class="min-w-0">
					<span class="block truncate font-medium">{displayName(profile)}</span>
					<span class="block truncate text-sm muted">@{profile.handle}</span>
				</span>
			</a>
		</li>
	{/each}
</ul>
