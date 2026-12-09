<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { Button, Icon, IconButton, Tabs } from '@atmo-dev/kit';
	import { ArrowUp, RefreshCw, Settings } from '@sketchyicons/svelte';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import NotificationRow from '#lib/components/notifications/NotificationRow.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostItem from '#lib/components/post/PostItem.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import {
		isHeld,
		isPartial,
		isSeen,
		markSeen,
		resume,
		notificationPager,
		TABS,
		top,
		type Tab
	} from '#lib/notifications/feed.svelte.js';
	import { seen } from '#lib/notifications/hydrate.js';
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
		// Returning to a list that has been seen: what was new then is not new now. Only the
		// tint goes. Nothing is fetched for it, so the list stays where the reader left it.
		if (isSeen() && all.items.some((item) => item.unread)) all.update((items) => items.map(seen));
	});
	/** Once the page has been put back where the reader left it. */
	const settled = async () => {
		await tick();
		await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
	};
	// A first page of the full list counts as seen once it is on screen. Something arriving
	// after that, in any tab, is loaded when the reader is near the top, and offered further
	// down, so the rows being read stay where they are.
	let offered = $state(false);
	// What the last attempt to catch up was made for: one attempt for each change, so a
	// request that fails is not repeated in a loop.
	let tried: { count: number; page: unknown; tab: Tab | null } = {
		count: 0,
		page: null,
		tab: null
	};
	/** Take in what is new: at once near the top, on request further down. */
	function arrive(count: number, current: typeof pager) {
		void settled().then(() => {
			if (pager !== current || current.loading) return;
			const next = onArrival(count, scrollY);
			if (next === 'offer') offered = true;
			else if (next === 'load') void current.revalidate();
		});
	}
	// A list being loaded for the first time: what it comes back with is up to date.
	let fresh: unknown = null;
	$effect(() => {
		const count = session.unreadNotifications;
		const page = top.current;
		const current = pager;
		if (!current.loaded) fresh = current;
		if (!session.signedIn || current.loading || !current.loaded) return;
		const upToDate = fresh === current;
		fresh = null;
		// Only the full list marks as seen: the other tabs leave things out.
		if (tab === 'all' && markSeen()) {
			// A list loaded ahead of this visit may be older than what is unread.
			if (count > 0 && page && Date.now() - page.requestedAt > 5_000) arrive(count, current);
			return;
		}
		if (count === tried.count && page === tried.page && tab === tried.tab) return;
		tried = { count, page, tab };
		if (count > 0 && !upToDate) arrive(count, current);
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
		<IconButton label="Refresh" onclick={() => pager.refresh()}>
			<Icon img={RefreshCw} size={18} />
		</IconButton>
		<IconButton label="Notification settings" href="/settings/notifications">
			<Icon img={Settings} size={18} />
		</IconButton>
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
				{#if isPartial(tab) && !pager.loading}
					<div class="flex items-center justify-between gap-3 border-b line px-4 py-2.5">
						<p class="text-sm muted">Some posts could not be loaded</p>
						<Button variant="secondary" size="sm" onclick={() => pager.refresh()}>Try again</Button>
					</div>
				{/if}
				<InfiniteList
					{pager}
					key={(item) => item.key}
					empty={TABS.find((t) => t.value === tab)?.empty}
					held={isHeld(tab)}
					onmore={() => {
						resume(tab);
						void pager.more();
					}}
				>
					{#snippet item(entry)}
						{#if entry.posts.length === 1 && entry.kind in { reply: 1, mention: 1, quote: 1, 'subscribed-post': 1 }}
							<div
								class={entry.unread ? 'bg-accent-500/6 dark:bg-accent-400/8' : ''}
								data-notification={entry.kind}
								data-unread={entry.unread || undefined}
							>
								{#if entry.unread}<span class="sr-only">New</span>{/if}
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
