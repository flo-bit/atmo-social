<script lang="ts">
	import { onMount } from 'svelte';
	import { Icon, IconButton, Tabs } from '@atmo-dev/kit';
	import {
		BadgeCheck,
		Bell,
		Heart,
		RefreshCw,
		Repeat2,
		UserPlus,
		Users,
		type IconNode
	} from '@sketchyicons/svelte';
	import { post } from '#lib/api.js';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import PostItem from '#lib/components/post/PostItem.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { notificationPager } from '#lib/notifications.js';
	import { session } from '#lib/state/session.svelte.js';
	import { ago, displayName } from '#lib/util/format.js';
	import { filled } from '#lib/util/icons.js';
	import { postHref, profileHref } from '#lib/util/uri.js';

	let tab = $state('all');
	let pager = $derived(notificationPager(tab === 'mentions'));

	const kinds: Record<string, { icon: IconNode; text: string; class?: string }> = {
		like: { icon: Heart, text: 'liked your post', class: 'action' },
		repost: { icon: Repeat2, text: 'reposted your post', class: 'action' },
		follow: { icon: UserPlus, text: 'followed you', class: 'action' },
		'starterpack-joined': { icon: Users, text: 'joined through your starter pack' },
		verified: { icon: BadgeCheck, text: 'verified you', class: 'action' },
		unverified: { icon: BadgeCheck, text: 'removed your verification' }
	};

	async function markSeen() {
		if (!session.signedIn) return;
		session.unreadNotifications = 0;
		await post('app.bsky.notification.updateSeen', { seenAt: new Date().toISOString() }).catch(
			() => {}
		);
	}
	onMount(() => {
		// Returning to a cached list should still show what arrived meanwhile.
		if (pager.loaded && session.unreadNotifications > 0) void pager.refresh();
		void markSeen();
	});
</script>

<svelte:head><title>Notifications · Atmo Social</title></svelte:head>

<PageHeader title="Notifications" root>
	{#if session.signedIn}
		<IconButton
			label="Refresh"
			onclick={async () => {
				await pager.refresh();
				void markSeen();
			}}><Icon img={RefreshCw} size={18} /></IconButton
		>
	{/if}
</PageHeader>

{#if session.signedIn}
	<Tabs
		items={[
			{ value: 'all', label: 'All' },
			{ value: 'mentions', label: 'Mentions' }
		]}
		bind:value={tab}
		label="Filter"
		class="tabs-bar"
	>
		{#snippet children(value)}
			{#if value === tab}
				<InfiniteList {pager} key={(item) => item.key} empty="No notifications yet">
					{#snippet item(entry)}
						{#if entry.kind === 'post'}
							<div class={entry.unread ? 'bg-accent-500/5' : ''}>
								<PostItem
									post={entry.post}
									replyTo={entry.reason === 'reply' && session.profile
										? session.profile
										: undefined}
								/>
							</div>
						{:else}
							{@const kind = kinds[entry.reason] ?? { icon: Bell, text: 'interacted with you' }}
							{@const first = entry.authors[0]}
							{@const href = entry.subject
								? postHref(entry.subject)
								: entry.authors.length === 1
									? profileHref(first)
									: undefined}
							<div
								class="relative flex gap-3 border-b line px-4 py-3 hover:recess {entry.unread
									? 'bg-accent-500/5'
									: ''}"
							>
								<!-- The row opens its subject; the people in it sit above and open themselves. -->
								{#if href}
									<a {href} class="absolute inset-0" aria-label="{displayName(first)} {kind.text}"
									></a>
								{/if}
								<span class="flex w-[42px] shrink-0 justify-end pt-1 {kind.class ?? 'muted'}">
									<Icon img={entry.reason === 'like' ? filled(kind.icon) : kind.icon} size={22} />
								</span>
								<span class="min-w-0 flex-1">
									<span class="flex items-center gap-1">
										{#each entry.authors.slice(0, 6) as author (author.did)}
											<UserAvatar profile={author} size={30} class="relative" />
										{/each}
										{#if entry.authors.length > 6}
											<span class="pl-1 text-sm muted">+{entry.authors.length - 6}</span>
										{/if}
									</span>
									<span class="mt-1.5 block text-[15px] leading-snug">
										<a href={profileHref(first)} class="relative font-semibold hover:underline"
											>{displayName(first)}</a
										>
										{#if entry.authors.length > 1}
											and {entry.authors.length - 1}
											{entry.authors.length === 2 ? 'other' : 'others'}
										{/if}
										{kind.text}
										<span class="muted">· {ago(entry.at)}</span>
									</span>
									{#if entry.subject}
										<span class="mt-1 line-clamp-3 block text-sm leading-snug wrap-anywhere muted">
											{(entry.subject.record as { text?: string }).text}
										</span>
									{/if}
								</span>
							</div>
						{/if}
					{/snippet}
				</InfiniteList>
			{/if}
		{/snippet}
	</Tabs>
{:else}
	<SignedOut text="Sign in to see your notifications" />
{/if}
