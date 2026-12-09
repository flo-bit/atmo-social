<script lang="ts">
	import { onMount } from 'svelte';
	import { Button, Icon, IconButton, Tabs } from '@atmo-dev/kit';
	import { BellOff, CheckCheck, Plus } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import { chat, convoName, convoPager, others, preview } from '#lib/chat.js';
	import { groupOf, isLocked } from '#lib/chat/types.js';
	import GroupAvatar from '#lib/components/chat/GroupAvatar.svelte';
	import NewChat from '#lib/components/chat/NewChat.svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { ago } from '#lib/util/format.js';

	let tab = $state('accepted');
	let convos = $derived(convoPager(tab as 'accepted' | 'request'));
	let anyUnread = $derived(convos.items.some((convo) => convo.unreadCount > 0));

	// The shared poller keeps the list current while it is on screen; a list restored from
	// an earlier visit is checked once, for what happened in between.
	onMount(() => {
		chat.listOpen = true;
		chat.wake();
		if (convos.loaded) void convos.revalidate();
		return () => (chat.listOpen = false);
	});

	let starting = $state(false);
	const readAll = () =>
		chat.readAll(tab as 'accepted' | 'request').catch((e) => toast(errorMessage(e)));
</script>

<PageHeader title="Messages" root>
	{#if session.signedIn}
		{#if anyUnread}
			<IconButton label="Mark all as read" onclick={readAll}>
				<Icon img={CheckCheck} size={18} />
			</IconButton>
		{/if}
		<Button size="sm" onclick={() => (starting = true)}>
			<Icon img={Plus} size={15} /> New chat
		</Button>
	{/if}
</PageHeader>

{#if session.signedIn}
	<Tabs
		items={[
			{ value: 'accepted', label: 'Chats' },
			{
				value: 'request',
				label: chat.requestCount ? `Requests (${chat.requestCount})` : 'Requests'
			}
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
					empty={value === 'request' ? 'No chat requests' : 'No chats yet'}
				>
					{#snippet item(convo)}
						{@const quiet = convo.muted || isLocked(convo)}
						<a
							href="/messages/{convo.id}"
							class="flex items-center gap-3 border-b line px-4 py-3 hover:recess"
						>
							<GroupAvatar members={others(convo)} group={!!groupOf(convo)} />
							<span class="min-w-0 flex-1">
								<span class="flex items-baseline gap-2">
									<span class="min-w-0 flex-1 truncate text-[15px] font-semibold">
										{convoName(convo)}
									</span>
									{#if convo.muted}
										<Icon img={BellOff} size={13} class="shrink-0 self-center muted" />
										<span class="sr-only">Muted</span>
									{/if}
									{#if convo.lastMessage && 'sentAt' in convo.lastMessage}
										<span class="shrink-0 text-xs muted">{ago(convo.lastMessage.sentAt)}</span>
									{/if}
								</span>
								<span class="flex items-center gap-2">
									<span
										class="min-w-0 flex-1 truncate text-sm {convo.unreadCount && !quiet
											? 'font-medium'
											: 'muted'}"
									>
										{preview(convo.lastMessage, convo)}
									</span>
									{#if convo.unreadCount}
										<span
											class="grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[11px] font-semibold {quiet
												? 'recess muted'
												: 'bg-accent-500 text-white'}"
										>
											{convo.unreadCount}<span class="sr-only"> unread</span>
										</span>
									{/if}
								</span>
							</span>
						</a>
					{/snippet}
				</InfiniteList>
			{/if}
		{/snippet}
	</Tabs>

	<NewChat bind:open={starting} />
{:else}
	<SignedOut text="Sign in to see your messages" />
{/if}
