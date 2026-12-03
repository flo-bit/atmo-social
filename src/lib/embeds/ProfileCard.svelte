<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import { whenNear } from '#lib/util/near.js';
	import { profileHref } from '#lib/util/uri.js';

	// A profile named by a link on its own line: a small card that opens the profile here. A
	// labelled account's picture is left out, as everywhere.
	let { ref, fallback }: LinkEmbedProps<{ actor: string }> = $props();

	let seen = $state(false);
	let found = $derived(seen ? query(...profileQuery(ref.actor)) : undefined);
	let profile = $derived(found?.data);
</script>

<div {@attach whenNear(() => (seen = true))} data-profile-embed={profile ? 'card' : 'link'}>
	{#if profile}
		<a
			href={profileHref(profile)}
			class="not-prose my-6 flex w-fit max-w-full items-center gap-3 rounded-ui border line py-3 pr-5 pl-3 font-sans no-underline hover:recess"
		>
			<UserAvatar {profile} size={40} link={false} />
			<span class="min-w-0">
				<span class="block truncate text-sm font-medium">{displayName(profile)}</span>
				<span class="block truncate text-xs muted">@{profile.handle}</span>
			</span>
		</a>
	{:else}{@render fallback()}{/if}
</div>
