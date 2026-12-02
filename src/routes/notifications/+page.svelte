<script lang="ts">
	import { onMount } from 'svelte';
	import { Button, Icon, IconButton, Tabs } from '@atmo-dev/kit';
	import { ArrowUp, RefreshCw, Settings } from '@sketchyicons/svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import NotificationRow from '#lib/components/notifications/NotificationRow.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostItem from '#lib/components/post/PostItem.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import {
		markSeen,
		notificationPager,
		TABS,
		top,
		type Tab
	} from '#lib/notifications/feed.svelte.js';
	import { onArrival } from '#lib/notifications/unread.js';
	import { session } from '#lib/state/session.svelte.js';

	let tab = $state<Tab>('all');
	let pager = $derived(notificationPager(tab));
	const all = notificationPager('all');

	const notes: Record<string, string> = {
		mention: 'Mentioned you',
		quote: 'Quoted you',
		'subscribed-post': 'Post alert'
	};

	onMount(() => {
		// A list loaded earlier, by a visit or ahead of this one, may be behind: there is
		// something unread it does not have, or what it shows as new has been seen since.
		const page = top.current;
		if (!all.loaded || !page) return;
		const age = Date.now() - page.requestedAt;
		if (
			(session.unreadNotifications > 0 && age > 5_000) ||
			(age > 15_000 && all.items.some((item) => item.unread))
		)
			void all.revalidate();
	});
	// A first page of the full list counts as seen once it is on screen. Something arriving
	// after that is loaded when the reader is near the top, and offered further down, so the
	// rows being read stay where they are.
	let offered = $state(false);
	// What the last attempt to catch up was made for: one attempt for each change, so a
	// request that fails is not repeated in a loop.
	let tried: { count: number; page: unknown } = { count: 0, page: null };
	$effect(() => {
		const count = session.unreadNotifications;
		const page = top.current;
		if (!session.signedIn || pager.loading || !pager.loaded) return;
		if (tab === 'all' && markSeen()) return;
		if (count === tried.count && page === tried.page) return;
		tried = { count, page };
		// Another tab marks nothing as seen; it only catches up.
		if (tab !== 'all') return void (count > 0 && pager.revalidate());
		const next = onArrival(count, scrollY);
		if (next === 'offer') offered = true;
		else if (next === 'load') void all.revalidate();
	});
	$effect(() => {
		if (!session.unreadNotifications) offered = false;
	});
	async function latest() {
		offered = false;
		tab = 'all';
		scrollTo({ top: 0 });
		await all.refresh();
	}
</script>

<PageHeader title="Notifications" root>
	{#if session.signedIn}
		<IconButton label="Refresh" onclick={() => pager.refresh()}
			><Icon img={RefreshCw} size={18} /></IconButton
		>
		<IconButton label="Notification settings" href="/settings/notifications"
			><Icon img={Settings} size={18} /></IconButton
		>
	{/if}
</PageHeader>

{#if session.signedIn}
	{#if offered}
		<div class="pointer-events-none sticky top-18 z-20 -mb-9 flex h-9 justify-center">
			<Button size="sm" class="pointer-events-auto shadow-md" onclick={latest}>
				<Icon img={ArrowUp} size={15} /> New notifications
			</Button>
		</div>
	{/if}
	<Tabs items={TABS} bind:value={tab} label="Filter" class="tabs-bar">
		{#snippet children(value)}
			{#if value === tab}
				<InfiniteList
					{pager}
					key={(item) => item.key}
					empty={TABS.find((t) => t.value === tab)?.empty}
				>
					{#snippet item(entry)}
						{#if entry.posts.length === 1 && entry.kind in { reply: 1, mention: 1, quote: 1, 'subscribed-post': 1 }}
							<div
								class={entry.unread ? 'bg-accent-500/6 dark:bg-accent-400/8' : ''}
								data-notification={entry.kind}
								data-unread={entry.unread || undefined}
							>
								<PostItem
									post={entry.posts[0]}
									replyTo={entry.kind === 'reply' && session.profile ? session.profile : undefined}
									via={notes[entry.kind] && tab !== 'alerts'
										? { label: notes[entry.kind] }
										: undefined}
								/>
							</div>
						{:else}
							<NotificationRow item={entry} />
						{/if}
					{/snippet}
				</InfiniteList>
			{/if}
		{/snippet}
	</Tabs>
{:else}
	<SignedOut text="Sign in to see your notifications" />
{/if}
