<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Input } from '@atmo-dev/kit';
	import { get } from '#lib/api.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { displayName } from '#lib/util/format.js';
	import UserAvatar from '../UserAvatar.svelte';

	// Search accounts; what happens to a result is up to the caller.
	let {
		action,
		onpick
	}: {
		/** Drawn at the end of each row. Without it the whole row is the button. */
		action?: Snippet<[Profile]>;
		onpick?: (profile: Profile) => void;
	} = $props();

	let q = $state('');
	let results = $state.raw<Profile[]>([]);
	$effect(() => {
		const term = q.trim();
		if (!term) {
			results = [];
			return;
		}
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			try {
				const r = await get(
					'app.bsky.actor.searchActorsTypeahead',
					{ q: term, limit: 8 },
					{ signal: controller.signal }
				);
				results = r.actors.filter((actor) => actor.did !== session.did);
			} catch {
				/* superseded or offline; keep the previous results */
			}
		}, 200);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});
</script>

{#snippet who(profile: Profile)}
	<UserAvatar {profile} size={36} link={false} />
	<span class="min-w-0 flex-1">
		<span class="block truncate text-sm font-medium">{displayName(profile)}</span>
		<span class="block truncate text-xs muted">@{profile.handle}</span>
	</span>
{/snippet}

<Input
	type="search"
	bind:value={q}
	placeholder="Search accounts"
	aria-label="Search accounts"
	data-autofocus
/>
<ul class="mt-3 grid gap-1">
	{#each results as profile (profile.did)}
		<li>
			{#if action}
				<div class="flex items-center gap-3 px-2 py-1.5">
					{@render who(profile)}
					{@render action(profile)}
				</div>
			{:else}
				<button
					type="button"
					class="flex w-full cursor-pointer items-center gap-3 rounded-ui px-2 py-2 text-left hover:recess"
					onclick={() => onpick?.(profile)}
				>
					{@render who(profile)}
				</button>
			{/if}
		</li>
	{/each}
</ul>
