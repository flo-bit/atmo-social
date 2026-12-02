<script lang="ts">
	import { Icon } from '@atmo-dev/kit';
	import {
		BadgeCheck,
		BadgeX,
		Bell,
		ChevronDown,
		Contact,
		Heart,
		Repeat2,
		UserCheck,
		UserPlus,
		Users,
		type IconNode
	} from '@sketchyicons/svelte';
	import FollowButton from '#lib/components/FollowButton.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { postUi } from '#lib/moderation.js';
	import type { NotificationItem } from '#lib/notifications/feed.svelte.js';
	import { describe, type Kind } from '#lib/notifications/group.js';
	import { preview } from '#lib/notifications/preview.js';
	import { session } from '#lib/state/session.svelte.js';
	import { ago, displayName, fullDate } from '#lib/util/format.js';
	import { filled } from '#lib/util/icons.js';
	import { postHref, profileHref } from '#lib/util/uri.js';

	// A row for something people did: who, what, the post it is about, and when.
	let { item }: { item: NotificationItem } = $props();

	const icons: Partial<Record<Kind, IconNode>> = {
		like: filled(Heart),
		'like-via-repost': filled(Heart),
		'feed-like': filled(Heart),
		repost: Repeat2,
		'repost-via-repost': Repeat2,
		follow: UserPlus,
		'follow-back': UserCheck,
		'starterpack-joined': Users,
		verified: BadgeCheck,
		unverified: BadgeX,
		'contact-match': Contact
	};
	const FACES = 6;

	let said = $derived(describe({ ...item, posts: Array(item.postCount) }));
	let first = $derived(item.authors[0]);
	let follows = $derived(item.kind === 'follow' || item.kind === 'follow-back');
	let several = $derived(item.posts.length > 1);
	// The row opens what it is about; names, pictures and posts in it open themselves.
	let href = $derived(
		item.posts.length === 1
			? postHref(item.posts[0])
			: (item.target?.href ??
					(item.authors.length === 1 && !several ? profileHref(first) : undefined))
	);
	let label = $derived(
		`${said.names.map(displayName).join(' and ')}${
			said.others ? ` and ${said.others} ${said.others === 1 ? 'other' : 'others'}` : ''
		} ${said.action}`
	);
	let open = $state(false);
	const shown = (post: NotificationItem['posts'][number]) => {
		const p = preview(post);
		const hidden = postUi(post, 'media', session.moderation).blurs.length > 0;
		return { text: p.text, thumb: hidden ? undefined : p.thumb };
	};
</script>

<div
	class="relative flex gap-3 border-b line px-4 py-3 {item.unread
		? 'bg-accent-500/6 dark:bg-accent-400/8'
		: 'hover:bg-base-100/60 dark:hover:bg-base-900/40'}"
	data-notification={item.kind}
	data-unread={item.unread || undefined}
>
	{#if href}<a {href} class="absolute inset-0" aria-label={label}></a>{/if}
	<span class="flex w-[42px] shrink-0 justify-end pt-1 {item.unread ? 'action' : 'muted'}">
		<Icon img={icons[item.kind] ?? Bell} size={21} />
	</span>
	<div class="min-w-0 flex-1">
		<div class="flex items-center gap-1">
			{#each item.authors.slice(0, FACES) as author (author.did)}
				<UserAvatar profile={author} size={30} class="relative" />
			{/each}
			{#if item.authors.length > 1}
				<button
					type="button"
					class="relative flex h-[30px] cursor-pointer items-center gap-0.5 rounded-full px-1.5 text-sm hover-action muted"
					aria-expanded={open}
					aria-label={open ? 'Hide people' : `Show all ${item.authors.length} people`}
					onclick={() => (open = !open)}
				>
					{#if item.authors.length > FACES}+{item.authors.length - FACES}{/if}
					<Icon
						img={ChevronDown}
						size={15}
						class="transition-transform motion-reduce:transition-none {open ? 'rotate-180' : ''}"
					/>
				</button>
			{/if}
			<time
				class="relative ml-auto shrink-0 pl-2 text-sm muted"
				datetime={item.at}
				title={fullDate(item.at)}>{ago(item.at)}</time
			>
			{#if follows && item.authors.length === 1}
				<span class="relative ml-2"><FollowButton profile={first} /></span>
			{/if}
		</div>

		<p class="mt-1.5 text-[15px] leading-snug wrap-anywhere">
			{#each said.names as author, index (author.did)}
				{#if index}<span> and </span>{/if}
				<a href={profileHref(author)} class="relative font-semibold hover-action"
					>{displayName(author)}</a
				>
			{/each}
			{#if said.others}
				and {said.others}
				{said.others === 1 ? 'other' : 'others'}
			{/if}
			{said.action}
			{#if item.target?.name}<span class="font-medium">{item.target.name}</span>{/if}
		</p>

		{#if open}
			<ul class="relative mt-2 mb-1">
				{#each item.authors as author (author.did)}
					<li class="flex items-center gap-2.5 py-1.5">
						<UserAvatar profile={author} size={30} />
						<a href={profileHref(author)} class="min-w-0 flex-1 truncate text-sm hover-action">
							<span class="font-semibold">{displayName(author)}</span>
							<span class="muted">@{author.handle}</span>
						</a>
						{#if follows}<FollowButton profile={author} />{/if}
					</li>
				{/each}
			</ul>
		{/if}

		{#if several}
			<ul class="mt-1">
				{#each item.posts.slice(0, 3) as post (post.uri)}
					<li>
						<a
							href={postHref(post)}
							class="relative block truncate py-0.5 text-sm leading-snug hover-action muted"
							>{shown(post).text}</a
						>
					</li>
				{/each}
				{#if item.postCount > 3}
					<li class="py-0.5 text-sm muted">and {item.postCount - 3} more</li>
				{/if}
			</ul>
		{:else if item.posts[0]}
			{@const post = shown(item.posts[0])}
			<div class="mt-1 flex items-start gap-3">
				<p class="line-clamp-2 min-w-0 flex-1 text-sm leading-snug wrap-anywhere muted">
					{post.text}
				</p>
				{#if post.thumb}
					<img
						src={post.thumb}
						alt=""
						loading="lazy"
						class="size-11 shrink-0 rounded-md object-cover"
					/>
				{/if}
			</div>
		{/if}
	</div>
</div>
