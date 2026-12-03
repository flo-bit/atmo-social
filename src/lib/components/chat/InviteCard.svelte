<script lang="ts">
	import { goto } from '$app/navigation';
	import { Button } from '@atmo-dev/kit';
	import { errorMessage, post } from '#lib/api.js';
	import { chat } from '#lib/chat.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { plural } from '#lib/util/format.js';

	// An invitation to a group chat, sent as a message.
	let { preview }: { preview: any } = $props();
	let usable = $derived(preview?.$type === 'chat.bsky.group.defs#joinLinkPreviewView');
	let busy = $state(false);
	let asked = $derived(!!preview?.viewer?.requestedAt);
	let sent = $state(false);

	async function join() {
		busy = true;
		try {
			const r = await post('chat.bsky.group.requestJoin', { code: preview.code });
			if (r.convo) {
				chat.put(r.convo);
				await goto(`/messages/${r.convo.id}`);
			} else {
				sent = true;
				toast('Request sent');
			}
		} catch (e) {
			toast(errorMessage(e));
		} finally {
			busy = false;
		}
	}
</script>

<div class="flex items-center gap-3 rounded-2xl border line px-3.5 py-2.5">
	{#if usable}
		<span class="min-w-0 flex-1">
			<span class="block truncate text-sm font-medium">{preview.name}</span>
			<span class="block text-xs muted"
				>Group chat · {preview.memberCount} {plural(preview.memberCount, 'member')}</span
			>
		</span>
		{#if preview.convo}
			<Button size="sm" variant="secondary" href="/messages/{preview.convo.id}">Open</Button>
		{:else if asked || sent}
			<span class="text-xs muted">Requested</span>
		{:else}
			<Button size="sm" variant="secondary" loading={busy} onclick={join}>
				{preview.requireApproval ? 'Ask to join' : 'Join'}
			</Button>
		{/if}
	{:else}
		<span class="text-sm muted">This invite no longer works</span>
	{/if}
</div>
