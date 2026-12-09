<script lang="ts">
	import { goto } from '$app/navigation';
	import { Button, Input, Modal } from '@atmo-dev/kit';
	import { X } from '@sketchyicons/svelte';
	import { Icon } from '@atmo-dev/kit';
	import { errorMessage, get, post } from '#lib/api.js';
	import { chat } from '#lib/chat.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { displayName } from '#lib/util/format.js';
	import { groupError } from './errors.js';
	import PeopleSearch from './PeopleSearch.svelte';

	// Start a chat with one person, or a group with several.
	let { open = $bindable(false) }: { open?: boolean } = $props();
	let group = $state(false);
	let name = $state('');
	let picked = $state.raw<Profile[]>([]);
	let busy = $state(false);
	$effect(() => {
		if (open) return;
		group = false;
		name = '';
		picked = [];
	});

	async function start(profile: Profile) {
		try {
			const { convo } = await get('chat.bsky.convo.getConvoForMembers', { members: [profile.did] });
			chat.put(convo);
			open = false;
			await goto(`/messages/${convo.id}`);
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	const toggle = (profile: Profile) =>
		(picked = picked.some((p) => p.did === profile.did)
			? picked.filter((p) => p.did !== profile.did)
			: [...picked, profile]);
	async function create() {
		busy = true;
		try {
			const { convo } = await post('chat.bsky.group.createGroup', {
				name: name.trim(),
				members: picked.map((p) => p.did)
			});
			chat.put(convo);
			chat.refreshLists();
			open = false;
			await goto(`/messages/${convo.id}`);
		} catch (e) {
			toast(groupError(e));
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open title={group ? 'New group' : 'New chat'}>
	{#if group}
		<Input bind:value={name} placeholder="Group name" aria-label="Group name" maxlength={50} />
		{#if picked.length}
			<ul class="mt-3 flex flex-wrap gap-1.5">
				{#each picked as profile (profile.did)}
					<li>
						<button
							type="button"
							class="flex cursor-pointer items-center gap-1 rounded-full recess py-1 pr-2 pl-3 text-sm"
							aria-label="Remove {displayName(profile)}"
							onclick={() => toggle(profile)}
						>
							{displayName(profile)}<Icon img={X} size={13} class="muted" />
						</button>
					</li>
				{/each}
			</ul>
		{/if}
		<div class="mt-3">
			<PeopleSearch>
				{#snippet action(profile)}
					{@const on = picked.some((p) => p.did === profile.did)}
					<Button size="sm" variant="secondary" onclick={() => toggle(profile)}>
						{on ? 'Remove' : 'Add'}
					</Button>
				{/snippet}
			</PeopleSearch>
		</div>
		<div class="mt-5 flex justify-between gap-2">
			<Button variant="ghost" onclick={() => (group = false)}>Back</Button>
			<Button disabled={!name.trim() || !picked.length} loading={busy} onclick={create}>
				Create group
			</Button>
		</div>
	{:else}
		<PeopleSearch onpick={start} />
		<div class="mt-4">
			<Button variant="ghost" size="sm" onclick={() => (group = true)}>New group</Button>
		</div>
	{/if}
</Modal>
