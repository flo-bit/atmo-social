<script lang="ts">
	import { Button, Input, Modal } from '@atmo-dev/kit';
	import { createRecord } from '#lib/actions.js';
	import { errorMessage, get } from '#lib/api.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { displayName } from '#lib/util/format.js';
	import UserAvatar from './UserAvatar.svelte';

	// Search accounts and add them to a list.
	let {
		open = $bindable(false),
		list,
		members,
		onadded
	}: {
		open?: boolean;
		list: string;
		/** DIDs already on the list. */
		members: Set<string>;
		onadded?: () => void;
	} = $props();

	let q = $state('');
	let results = $state.raw<Profile[]>([]);
	let added = $state<string[]>([]);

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
				results = r.actors;
			} catch {
				/* superseded or offline; keep the previous results */
			}
		}, 200);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});

	async function add(profile: Profile) {
		try {
			await createRecord('app.bsky.graph.listitem', {
				subject: profile.did,
				list,
				createdAt: new Date().toISOString()
			});
			added.push(profile.did);
			onadded?.();
		} catch (e) {
			toast(errorMessage(e));
		}
	}
</script>

<Modal bind:open title="Add people">
	<Input
		type="search"
		bind:value={q}
		placeholder="Search accounts"
		aria-label="Search accounts"
		data-autofocus
	/>
	<ul class="mt-3 grid gap-1">
		{#each results as profile (profile.did)}
			{@const done = members.has(profile.did) || added.includes(profile.did)}
			<li class="flex items-center gap-3 py-1.5">
				<UserAvatar {profile} size={36} link={false} />
				<span class="min-w-0 flex-1">
					<span class="block truncate text-sm font-medium">{displayName(profile)}</span>
					<span class="block truncate text-xs muted">@{profile.handle}</span>
				</span>
				<Button size="sm" variant="secondary" disabled={done} onclick={() => add(profile)}>
					{done ? 'Added' : 'Add'}
				</Button>
			</li>
		{/each}
	</ul>
</Modal>
