<script lang="ts">
	import { goto } from '$app/navigation';
	import { Button, Modal } from '@atmo-dev/kit';
	import { errorMessage, post } from '#lib/api.js';
	import { chat } from '#lib/chat.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { displayName, plural } from '#lib/util/format.js';

	// An invitation to a group chat, sent as a message.
	let {
		preview,
		request = false
	}: {
		preview: any;
		/** In a message request, from someone not accepted yet: nothing can be joined from here. */
		request?: boolean;
	} = $props();
	let usable = $derived(preview?.$type === 'chat.bsky.group.defs#joinLinkPreviewView');
	let busy = $state(false);
	let asked = $derived(!!preview?.viewer?.requestedAt);
	let sent = $state(false);
	let confirming = $state(false);
	let full = $derived(usable && preview.memberCount >= preview.memberLimit);
	let members = $derived(
		usable ? `${preview.memberCount} ${plural(preview.memberCount, 'member')}` : ''
	);

	async function join() {
		busy = true;
		try {
			const r = await post('chat.bsky.group.requestJoin', { code: preview.code });
			confirming = false;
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
			<span class="block text-xs muted">Group chat · {members}</span>
		</span>
		{#if preview.convo}
			<Button size="sm" variant="secondary" href="/messages/{preview.convo.id}">Open</Button>
		{:else if asked || sent}
			<span class="text-xs muted">Requested</span>
		{:else if full}
			<span class="text-xs muted">Full</span>
		{:else if !request}
			<Button size="sm" variant="secondary" onclick={() => (confirming = true)}>
				{preview.requireApproval ? 'Ask to join' : 'Join'}
			</Button>
		{/if}
	{:else}
		<span class="text-sm muted">This invite no longer works</span>
	{/if}
</div>

{#if usable}
	<!-- Joining is never one click: it puts you in a group, possibly with strangers. -->
	<Modal
		bind:open={confirming}
		title={preview.requireApproval ? `Ask to join “${preview.name}”?` : `Join “${preview.name}”?`}
		description="Group chat with {members}, run by {displayName(
			preview.owner
		)}. {preview.requireApproval
			? 'They decide whether you can join.'
			: 'You join right away, and everyone in it can message you there.'}"
	>
		<div class="flex justify-end gap-2">
			<Button variant="ghost" onclick={() => (confirming = false)}>Cancel</Button>
			<Button loading={busy} onclick={join}
				>{preview.requireApproval ? 'Ask to join' : 'Join'}</Button
			>
		</div>
	</Modal>
{/if}
