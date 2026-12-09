<script lang="ts">
	import { untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { Button, Icon, IconButton, Input, Modal } from '@atmo-dev/kit';
	import { Check, Pencil, X } from '@sketchyicons/svelte';
	import { copy } from '#lib/actions.js';
	import { get, post } from '#lib/api.js';
	import { chat } from '#lib/chat.js';
	import type { Thread } from '#lib/chat/store.svelte.js';
	import { groupOf, type ChatProfile } from '#lib/chat/types.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { displayName, plural } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';
	import UserAvatar from '../UserAvatar.svelte';
	import { groupError } from './errors.js';
	import PeopleSearch from './PeopleSearch.svelte';

	// A group's name, members and what its admin can change.
	let { open = $bindable(false), thread }: { open?: boolean; thread: Thread } = $props();

	let convo = $derived(thread.convo);
	let group = $derived(groupOf(convo));
	let id = $derived(thread.id);
	let members = $derived(thread.members ?? convo?.members ?? []);
	const role = (member: ChatProfile) => (member.kind as { role?: string } | undefined)?.role;
	let owner = $derived(
		[...members, ...thread.profiles.values()].find((m) => role(m) === 'owner')?.did
	);
	let admin = $derived(!!owner && owner === session.did);
	let locked = $derived(!!group && group.lockStatus !== 'unlocked');
	let ended = $derived(group?.lockStatus === 'locked-permanently');
	let link = $derived(group?.joinLink?.enabledStatus === 'enabled' ? group.joinLink : undefined);

	let adding = $state(false);
	let renaming = $state(false);
	let name = $state('');
	let busy = $state('');
	let requests = $state.raw<{ requestedBy: ChatProfile }[]>([]);

	$effect(() => {
		if (!open) {
			adding = renaming = false;
			return;
		}
		void chat.loadMembers(id).catch(() => {});
	});
	// Only the admin is told about people asking to join.
	// Asked for again only when their number changes, not with every event in the group.
	let asking = $derived(admin ? (group?.joinRequestCount ?? 0) : 0);
	$effect(() => {
		if (!open || !asking) return void (requests = []);
		const convoId = id;
		void get('chat.bsky.group.listJoinRequests', { convoId })
			.then((r) => {
				requests = r.requests;
				if (untrack(() => group?.unreadJoinRequestCount))
					void post('chat.bsky.group.updateJoinRequestsRead', { convoId }).catch(() => {});
			})
			.catch(() => {});
	});

	async function run(what: string, work: () => Promise<unknown>) {
		busy = what;
		try {
			await work();
		} catch (e) {
			toast(groupError(e));
		} finally {
			busy = '';
		}
	}
	const rename = () =>
		run('rename', async () => {
			const r = await post('chat.bsky.group.editGroup', { convoId: id, name: name.trim() });
			chat.put(r.convo);
			renaming = false;
		});
	const add = (profile: { did: string }) =>
		run(profile.did, async () => {
			const r = await post('chat.bsky.group.addMembers', { convoId: id, members: [profile.did] });
			chat.put(r.convo);
			await chat.loadMembers(id);
		});
	const remove = (member: ChatProfile) => {
		if (!confirm(`Remove ${displayName(member)}? They can only come back if invited again.`))
			return;
		void run(member.did, async () => {
			const r = await post('chat.bsky.group.removeMembers', {
				convoId: id,
				members: [member.did]
			});
			chat.put(r.convo);
			await chat.loadMembers(id);
		});
	};
	const lock = (on: boolean) => {
		if (on && !confirm('Lock this chat? Members can still read it, but nobody can write.')) return;
		void run('lock', async () => {
			const r = await post(on ? 'chat.bsky.convo.lockConvo' : 'chat.bsky.convo.unlockConvo', {
				convoId: id
			});
			chat.put(r.convo);
		});
	};
	const setLink = (on: boolean) =>
		run('link', async () => {
			if (on && !group?.joinLink)
				await post('chat.bsky.group.createJoinLink', {
					convoId: id,
					joinRule: 'anyone',
					requireApproval: true
				});
			else
				await post(on ? 'chat.bsky.group.enableJoinLink' : 'chat.bsky.group.disableJoinLink', {
					convoId: id
				});
			chat.put((await get('chat.bsky.convo.getConvo', { convoId: id })).convo);
		});
	const answer = (member: ChatProfile, yes: boolean) =>
		run(member.did, async () => {
			await post(yes ? 'chat.bsky.group.approveJoinRequest' : 'chat.bsky.group.rejectJoinRequest', {
				convoId: id,
				member: member.did
			});
			requests = requests.filter((r) => r.requestedBy.did !== member.did);
			chat.put((await get('chat.bsky.convo.getConvo', { convoId: id })).convo);
			if (yes) await chat.loadMembers(id);
		});
	function leave() {
		const warning = admin
			? 'Leave this group? You are its admin: the chat will be locked for good, and you cannot come back.'
			: 'Leave this group? You can only come back if invited again.';
		if (!confirm(warning)) return;
		void run('leave', async () => {
			// An admin can only leave a locked chat.
			if (admin && !locked) await post('chat.bsky.convo.lockConvo', { convoId: id });
			await chat.leave(id);
			open = false;
			await goto('/messages');
		});
	}
</script>

{#snippet row(member: ChatProfile)}
	<a href={profileHref(member)} class="flex min-w-0 flex-1 items-center gap-3">
		<UserAvatar profile={member} size={36} link={false} />
		<span class="min-w-0 flex-1">
			<span class="block truncate text-sm font-medium">
				{displayName(member)}{#if member.did === session.did}<span class="ml-1 font-normal muted">
						· you
					</span>{/if}
			</span>
			<span class="block truncate text-xs muted">
				@{member.handle}{role(member) === 'owner' ? ' · admin' : ''}
			</span>
		</span>
	</a>
{/snippet}

<Modal bind:open title={adding ? 'Add people' : (group?.name ?? 'Group')}>
	{#if !group}
		<!-- Nothing to show for a chat between two people. -->
	{:else if adding}
		<PeopleSearch>
			{#snippet action(profile)}
				{@const there = members.some((m) => m.did === profile.did)}
				<Button
					size="sm"
					variant="secondary"
					disabled={there}
					loading={busy === profile.did}
					onclick={() => add(profile)}
				>
					{there ? 'Added' : 'Add'}
				</Button>
			{/snippet}
		</PeopleSearch>
		<div class="mt-5"><Button variant="ghost" onclick={() => (adding = false)}>Back</Button></div>
	{:else}
		{#if renaming}
			<form
				class="mb-5 flex gap-2"
				onsubmit={(e) => {
					e.preventDefault();
					if (name.trim()) void rename();
				}}
			>
				<Input bind:value={name} aria-label="Group name" maxlength={50} class="flex-1" />
				<Button type="submit" disabled={!name.trim()} loading={busy === 'rename'}>Save</Button>
			</form>
		{/if}
		<div class="mb-2 flex items-center justify-between gap-2">
			<p class="text-sm muted">
				{group.memberCount}
				{plural(group.memberCount, 'member')}{ended ? ' · ended' : locked ? ' · locked' : ''}
			</p>
			{#if admin && !locked}
				<span class="flex gap-1">
					{#if !renaming}
						<Button
							size="sm"
							variant="ghost"
							onclick={() => {
								name = group?.name ?? '';
								renaming = true;
							}}
						>
							<Icon img={Pencil} size={14} /> Rename
						</Button>
					{/if}
					<Button size="sm" variant="secondary" onclick={() => (adding = true)}>Add people</Button>
				</span>
			{/if}
		</div>

		{#if requests.length}
			<p class="mt-4 mb-1 text-xs muted">Asking to join</p>
			<ul class="grid gap-1">
				{#each requests as request (request.requestedBy.did)}
					<li class="flex items-center gap-2 py-1.5">
						{@render row(request.requestedBy)}
						<IconButton
							label="Decline {displayName(request.requestedBy)}"
							size="sm"
							onclick={() => answer(request.requestedBy, false)}
						>
							<Icon img={X} size={16} />
						</IconButton>
						<IconButton
							label="Let {displayName(request.requestedBy)} in"
							size="sm"
							variant="secondary"
							onclick={() => answer(request.requestedBy, true)}
						>
							<Icon img={Check} size={16} />
						</IconButton>
					</li>
				{/each}
			</ul>
			<p class="mt-4 mb-1 text-xs muted">Members</p>
		{/if}

		<ul class="grid gap-1">
			{#each members as member (member.did)}
				<li class="flex items-center gap-2 py-1.5">
					{@render row(member)}
					{#if admin && member.did !== session.did}
						<Button
							size="sm"
							variant="ghost"
							loading={busy === member.did}
							onclick={() => remove(member)}
						>
							Remove
						</Button>
					{/if}
				</li>
			{/each}
		</ul>
		{#if !thread.members && group.memberCount > members.length}
			<p class="py-2 text-xs muted">Loading members…</p>
		{/if}

		{#if link || admin}
			<div class="mt-5 flex flex-wrap items-center justify-between gap-2 border-t line pt-4">
				<span class="min-w-0">
					<span class="block text-sm">Invite link</span>
					{#if link}
						<span class="block truncate text-xs muted">bsky.app/chat/{link.code}</span>
					{:else}
						<span class="block text-xs muted">Off</span>
					{/if}
				</span>
				<span class="flex gap-1">
					{#if link}
						<Button
							size="sm"
							variant="secondary"
							onclick={() => copy(`https://bsky.app/chat/${link.code}`)}
						>
							Copy
						</Button>
					{/if}
					{#if admin && !locked}
						<Button
							size="sm"
							variant="ghost"
							loading={busy === 'link'}
							onclick={() => setLink(!link)}
						>
							{link ? 'Turn off' : 'Turn on'}
						</Button>
					{/if}
				</span>
			</div>
		{/if}

		<div class="mt-5 flex flex-wrap justify-between gap-2 border-t line pt-4">
			{#if admin && !ended && !group.lockStatusModerationOverride}
				<Button variant="ghost" loading={busy === 'lock'} onclick={() => lock(!locked)}>
					{locked ? 'Unlock chat' : 'Lock chat'}
				</Button>
			{:else}<span></span>{/if}
			<Button
				variant="ghost"
				class="red text-accent-700 dark:text-accent-300"
				loading={busy === 'leave'}
				onclick={leave}
			>
				Leave group
			</Button>
		</div>
	{/if}
</Modal>
