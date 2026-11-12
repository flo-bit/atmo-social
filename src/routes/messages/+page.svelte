<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { Button, Icon, Input, Modal, Tabs } from '@atmo-dev/kit';
	import { Plus } from '@sketchyicons/svelte';
	import { errorMessage, get } from '#lib/api.js';
	import { convoName, others, preview, type Convo } from '#lib/chat.js';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { Pager, pager } from '#lib/state/pager.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import type { Profile } from '#lib/types.js';
	import { ago, displayName } from '#lib/util/format.js';

	let tab = $state('accepted');
	const list = (status: string) =>
		pager(
			`convos:${status}`,
			() =>
				new Pager<Convo>(
					async (cursor) => {
						const r = await get('chat.bsky.convo.listConvos', { status, cursor, limit: 30 });
						return { items: r.convos, cursor: r.cursor };
					},
					(convo) => convo.id
				)
		);
	let convos = $derived(list(tab));

	onMount(() => {
		// A cached list would miss messages that arrived in the meantime.
		if (convos.loaded) void convos.refresh();
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible' && convos.loaded && !convos.loading)
				void convos.refresh();
		}, 15_000);
		return () => clearInterval(timer);
	});

	let starting = $state(false);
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
				results = r.actors;
			} catch {
				/* superseded or offline */
			}
		}, 200);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	});
	async function start(profile: Profile) {
		try {
			const { convo } = await get('chat.bsky.convo.getConvoForMembers', { members: [profile.did] });
			starting = false;
			await goto(`/messages/${convo.id}`);
		} catch (e) {
			toast(errorMessage(e));
		}
	}
</script>

<svelte:head><title>Messages · Atmo Social</title></svelte:head>

<PageHeader title="Messages" root>
	{#if session.signedIn}
		<Button size="sm" onclick={() => (starting = true)}
			><Icon img={Plus} size={15} /> New chat</Button
		>
	{/if}
</PageHeader>

{#if session.signedIn}
	<Tabs
		items={[
			{ value: 'accepted', label: 'Chats' },
			{ value: 'request', label: 'Requests' }
		]}
		bind:value={tab}
		label="Conversations"
		class="tabs-bar"
	>
		{#snippet children(value)}
			{#if value === tab}
				<InfiniteList
					pager={convos}
					key={(convo) => convo.id}
					empty={value === 'request' ? 'No chat requests' : 'No conversations yet'}
				>
					{#snippet item(convo)}
						{@const first = others(convo)[0]}
						<a
							href="/messages/{convo.id}"
							class="flex items-center gap-3 border-b line px-4 py-3 hover:recess"
						>
							<UserAvatar profile={first} size={46} link={false} />
							<span class="min-w-0 flex-1">
								<span class="flex items-baseline gap-2">
									<span class="min-w-0 flex-1 truncate text-[15px] font-semibold"
										>{convoName(convo)}</span
									>
									{#if convo.lastMessage && 'sentAt' in convo.lastMessage}
										<span class="shrink-0 text-xs muted">{ago(convo.lastMessage.sentAt)}</span>
									{/if}
								</span>
								<span class="flex items-center gap-2">
									<span
										class="min-w-0 flex-1 truncate text-sm {convo.unreadCount
											? 'font-medium'
											: 'muted'}">{preview(convo.lastMessage, convo)}</span
									>
									{#if convo.unreadCount}
										<span
											class="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-accent-500 px-1.5 text-[11px] font-semibold text-white"
											>{convo.unreadCount}<span class="sr-only"> unread</span></span
										>
									{/if}
								</span>
							</span>
						</a>
					{/snippet}
				</InfiniteList>
			{/if}
		{/snippet}
	</Tabs>

	<Modal bind:open={starting} title="New chat">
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
					<button
						type="button"
						class="flex w-full cursor-pointer items-center gap-3 rounded-ui px-2 py-2 text-left hover:recess"
						onclick={() => start(profile)}
					>
						<UserAvatar {profile} size={36} link={false} />
						<span class="min-w-0 flex-1">
							<span class="block truncate text-sm font-medium">{displayName(profile)}</span>
							<span class="block truncate text-xs muted">@{profile.handle}</span>
						</span>
					</button>
				</li>
			{/each}
		</ul>
	</Modal>
{:else}
	<SignedOut text="Sign in to see your messages" />
{/if}
