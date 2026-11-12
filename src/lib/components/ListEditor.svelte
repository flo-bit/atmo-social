<script lang="ts">
	import type { AppBskyGraphDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import { Button, Input, Label, Modal, Select, Textarea } from '@atmo-dev/kit';
	import { createRecord, putRecord } from '#lib/actions.js';
	import { errorMessage, get } from '#lib/api.js';
	import { dropPagers } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { parseAtUri, recordHref } from '#lib/util/uri.js';

	// Create a list, or edit an existing one's details.
	let {
		open = $bindable(false),
		list,
		onsaved
	}: { open?: boolean; list?: AppBskyGraphDefs.ListView; onsaved?: () => void } = $props();

	let name = $state('');
	let description = $state('');
	let purpose = $state('app.bsky.graph.defs#curatelist');
	let busy = $state(false);
	let error = $state('');

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			name = list?.name ?? '';
			description = list?.description ?? '';
			purpose = list?.purpose ?? 'app.bsky.graph.defs#curatelist';
			error = '';
		}
		wasOpen = open;
	});

	async function save() {
		if (!name.trim()) return;
		busy = true;
		error = '';
		try {
			if (list) {
				const rkey = parseAtUri(list.uri)!.rkey;
				const existing = await get('com.atproto.repo.getRecord', {
					repo: session.did,
					collection: 'app.bsky.graph.list',
					rkey
				});
				await putRecord(
					'app.bsky.graph.list',
					rkey,
					{
						...(existing.value as Record<string, unknown>),
						name: name.trim(),
						description: description.trim()
					},
					existing.cid
				);
				open = false;
				toast('List updated');
				setTimeout(() => onsaved?.(), 1000);
			} else {
				const res = await createRecord('app.bsky.graph.list', {
					name: name.trim(),
					description: description.trim() || undefined,
					purpose,
					createdAt: new Date().toISOString()
				});
				dropPagers('my-lists');
				open = false;
				toast('List created');
				await goto(recordHref(res.uri) ?? '/lists');
			}
		} catch (e) {
			error = errorMessage(e);
		} finally {
			busy = false;
		}
	}
</script>

<Modal bind:open title={list ? 'Edit list' : 'New list'} dismissible={!busy}>
	<form
		class="grid gap-4"
		onsubmit={(e) => {
			e.preventDefault();
			void save();
		}}
	>
		<div class="grid gap-1.5">
			<Label for="list-name">Name</Label>
			<Input id="list-name" bind:value={name} maxlength={64} required data-autofocus />
		</div>
		<div class="grid gap-1.5">
			<Label for="list-description">Description</Label>
			<Textarea id="list-description" bind:value={description} maxlength={300} rows={3} />
		</div>
		{#if !list}
			<div class="grid gap-1.5">
				<Label for="list-purpose">Type</Label>
				<Select id="list-purpose" bind:value={purpose}>
					<option value="app.bsky.graph.defs#curatelist">List — a feed of chosen accounts</option>
					<option value="app.bsky.graph.defs#modlist"
						>Moderation list — mute or block in bulk</option
					>
				</Select>
			</div>
		{/if}
		{#if error}<p class="red text-sm action" role="alert">{error}</p>{/if}
		<div class="flex justify-end gap-2">
			<Button variant="ghost" onclick={() => (open = false)} disabled={busy}>Cancel</Button>
			<Button type="submit" loading={busy} disabled={!name.trim()}>Save</Button>
		</div>
	</form>
</Modal>
