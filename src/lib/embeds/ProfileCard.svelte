<script lang="ts">
	import type { LinkEmbedProps } from '@atmo-dev/kit';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { get } from '#lib/api.js';
	import { profileListed, profileUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { currentAuthor } from '#lib/state/shadow.svelte.js';
	import { query } from '#lib/state/query.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import { whenNear } from '#lib/util/near.js';
	import { profileHref } from '#lib/util/uri.js';

	// A profile named by a link on its own line: a small card that opens the profile here.
	let { ref, fallback }: LinkEmbedProps<{ actor: string }> = $props();

	// Read without the profile page's query, which gets the banner ready. The card is only
	// for an account a list of accounts would show the reader as it is: a blocked, muted or
	// labelled one stays the link it was written as, and none of its pictures are asked for.
	let seen = $state(false);
	let found = $derived(
		seen
			? query(`embed:profile:${session.did ?? ''}:${ref.actor}`, () =>
					get('app.bsky.actor.getProfile', { actor: ref.actor })
				)
			: undefined
	);
	let profile = $derived(
		found?.data &&
			session.prefsReady &&
			profileListed(currentAuthor(found.data), session.moderation) &&
			!profileUi(found.data, 'media', session.moderation).blurs.length
			? found.data
			: undefined
	);
</script>

<div {@attach whenNear(() => (seen = true))} data-profile-embed={profile ? 'card' : 'link'}>
	{#if profile}
		<a
			href={profileHref(profile)}
			class="not-prose flex w-fit max-w-full items-center gap-3 rounded-ui border line py-3 pr-5 pl-3 font-sans no-underline hover:recess"
		>
			<UserAvatar {profile} size={40} link={false} />
			<span class="min-w-0">
				<span class="block truncate text-sm font-medium">{displayName(profile)}</span>
				<span class="block truncate text-xs muted">@{profile.handle}</span>
			</span>
		</a>
	{:else}{@render fallback()}{/if}
</div>
