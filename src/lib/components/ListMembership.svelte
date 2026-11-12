<script lang="ts">
	import { Button, Checkbox, Modal } from '@atmo-dev/kit';
	import { createRecord, deleteRecord } from '#lib/actions.js';
	import { errorMessage, get } from '#lib/api.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import Spinner from './Spinner.svelte';

	// Add or remove an account from the viewer's lists.
	let {
		open = $bindable(false),
		subject
	}: { open?: boolean; subject: { did: string; handle: string } } = $props();

	type Entry = { uri: string; name: string; purpose: string; item?: string; busy?: boolean };
	let lists = $state<Entry[]>([]);
	let loading = $state(false);
	let error = $state('');

	$effect(() => {
		if (!open) return;
		const did = subject.did;
		loading = true;
		error = '';
		lists = [];
		void (async () => {
			try {
				const all: Entry[] = [];
				let cursor: string | undefined;
				do {
					const res = await get('app.bsky.graph.getListsWithMembership', {
						actor: did,
						limit: 100,
						cursor
					});
					for (const entry of res.listsWithMembership)
						all.push({
							uri: entry.list.uri,
							name: entry.list.name,
							purpose: entry.list.purpose,
							item: entry.listItem?.uri
						});
					cursor = res.cursor;
				} while (cursor && all.length < 500);
				if (did === subject.did) lists = all;
			} catch (e) {
				error = errorMessage(e);
			} finally {
				loading = false;
			}
		})();
	});

	async function toggle(entry: Entry) {
		if (entry.busy) return;
		entry.busy = true;
		try {
			if (entry.item) {
				await deleteRecord(entry.item);
				entry.item = undefined;
			} else {
				const res = await createRecord('app.bsky.graph.listitem', {
					subject: subject.did,
					list: entry.uri,
					createdAt: new Date().toISOString()
				});
				entry.item = res.uri;
			}
		} catch (e) {
			toast(errorMessage(e));
		} finally {
			entry.busy = false;
		}
	}
</script>

<Modal bind:open title="Add to lists" description="@{subject.handle}">
	{#if loading}
		<Spinner />
	{:else if error}
		<p class="text-sm muted">{error}</p>
	{:else if !lists.length}
		<p class="text-sm muted">You have no lists yet.</p>
		<Button href="/lists" variant="secondary" class="mt-4" onclick={() => (open = false)}>
			Create a list
		</Button>
	{:else}
		<ul class="grid gap-1">
			{#each lists as entry (entry.uri)}
				<li>
					<label class="flex cursor-pointer items-center gap-3 rounded-ui px-2 py-2 hover:recess">
						<Checkbox checked={!!entry.item} disabled={entry.busy} onchange={() => toggle(entry)} />
						<span class="min-w-0 flex-1">
							<span class="block truncate text-sm font-medium">{entry.name}</span>
							<span class="block text-xs muted">
								{entry.purpose.endsWith('modlist') ? 'Moderation list' : 'List'}
							</span>
						</span>
					</label>
				</li>
			{/each}
		</ul>
	{/if}
</Modal>
