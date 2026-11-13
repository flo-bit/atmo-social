<script lang="ts">
	import { Icon, IconButton, Modal } from '@atmo-dev/kit';
	import { Trash2 } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import { deleteDraft, listDrafts, type DraftSummary } from '#lib/drafts.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { ago } from '#lib/util/format.js';
	import Spinner from '../Spinner.svelte';

	let {
		open = $bindable(false),
		onselect
	}: { open?: boolean; onselect: (draft: DraftSummary) => void } = $props();

	let drafts = $state.raw<DraftSummary[]>([]);
	let loading = $state(false);
	let error = $state('');

	$effect(() => {
		if (!open) return;
		loading = true;
		error = '';
		void listDrafts()
			.then((list) => (drafts = list))
			.catch((e) => (error = errorMessage(e)))
			.finally(() => (loading = false));
	});

	async function remove(draft: DraftSummary) {
		try {
			await deleteDraft(draft);
			drafts = drafts.filter((d) => d.id !== draft.id);
		} catch (e) {
			toast(errorMessage(e));
		}
	}
</script>

<Modal bind:open title="Drafts" class="max-w-md">
	{#if loading && !drafts.length}
		<Spinner />
	{:else if error}
		<p class="text-sm muted">{error}</p>
	{:else if !drafts.length}
		<p class="text-sm muted">No drafts</p>
	{:else}
		<ul class="-mx-2 grid gap-1">
			{#each drafts as draft (draft.id)}
				<li class="flex items-center gap-1">
					<button
						type="button"
						class="min-w-0 flex-1 cursor-pointer rounded-ui px-2 py-2 text-left hover:recess"
						onclick={() => {
							onselect(draft);
							open = false;
						}}
					>
						<span class="line-clamp-2 text-sm wrap-anywhere">
							{draft.text || (draft.media ? 'Media' : 'Empty draft')}
						</span>
						<span class="mt-0.5 block text-xs muted">
							{ago(draft.updatedAt)}
							{draft.posts > 1 ? ` · ${draft.posts} posts` : ''}
							{draft.media ? ` · ${draft.media} attached` : ''}
							{draft.missing ? ` · ${draft.missing} not on this device` : ''}
						</span>
					</button>
					<IconButton label="Delete draft" size="sm" onclick={() => remove(draft)}>
						<Icon img={Trash2} size={17} />
					</IconButton>
				</li>
			{/each}
		</ul>
	{/if}
</Modal>
