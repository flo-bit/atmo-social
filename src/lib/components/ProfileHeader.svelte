<script lang="ts">
	import type { AppBskyActorDefs } from '@atcute/bluesky';
	import { goto } from '$app/navigation';
	import {
		Avatar,
		Badge,
		Button,
		Icon,
		IconButton,
		blueskyProfileToProfileData
	} from '@atmo-dev/kit';
	import {
		ArrowLeft,
		Ban,
		Bell,
		BellRing,
		Ellipsis,
		Flag,
		Link,
		ListPlus,
		MessageCircle,
		Search,
		Share,
		VolumeX
	} from '@sketchyicons/svelte';
	import { copy, setActivitySubscription, share, toggleBlock, toggleMute } from '#lib/actions.js';
	import { errorMessage, get } from '#lib/api.js';
	import { causeLabel, profileUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { offerBack, openReport, settings, showPhotos } from '#lib/state/ui.svelte.js';
	import { compact } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';
	import EditProfile from './EditProfile.svelte';
	import FollowButton from './FollowButton.svelte';
	import ListMembership from './ListMembership.svelte';
	import { goBack } from './PageHeader.svelte';
	import Menu from './Menu.svelte';
	import Text from './Text.svelte';

	let {
		profile,
		onchanged
	}: { profile: AppBskyActorDefs.ProfileViewDetailed; onchanged?: () => void } = $props();

	let shadow = $derived(profileState(profile));
	let mine = $derived(profile.did === session.did);
	$effect(() => {
		if (!mine) return offerBack();
	});
	let href = $derived(profileHref(profile));
	let name = $derived(profile.displayName?.trim() || profile.handle);
	let media = $derived(profileUi(profile, 'media', session.moderation));
	let view = $derived(profileUi(profile, 'view', session.moderation));
	let hideMedia = $derived(media.blurs.length > 0);
	let links = $derived(blueskyProfileToProfileData(profile)?.links ?? []);
	let canMessage = $derived(
		session.signedIn &&
			!mine &&
			!shadow.blocking &&
			!shadow.blockedBy &&
			(profile.associated?.chat?.allowIncoming === 'all' ||
				(profile.associated?.chat?.allowIncoming !== 'none' && !!shadow.followedBy))
	);
	// Being told of someone's posts is theirs to allow: to followers unless they chose mutuals
	// or nobody. Someone already subscribed can always stop.
	let notified = $derived(shadow.activity.post || shadow.activity.reply);
	let canNotify = $derived.by(() => {
		if (!session.signedIn || mine || shadow.blocking || shadow.blockedBy) return false;
		if (notified) return true;
		const allowed = profile.associated?.activitySubscription?.allowSubscriptions ?? 'followers';
		if (!shadow.following) return false;
		return allowed === 'followers' || (allowed === 'mutuals' && !!shadow.followedBy);
	});
	const notifyChoices = [
		{ label: 'Posts', post: true, reply: false },
		{ label: 'Posts and replies', post: true, reply: true },
		{ label: 'Off', post: false, reply: false }
	];
	let editing = $state(false);
	let listing = $state(false);

	async function message() {
		try {
			const { convo } = await get('chat.bsky.convo.getConvoForMembers', { members: [profile.did] });
			await goto(`/messages/${convo.id}`);
		} catch (e) {
			toast(errorMessage(e));
		}
	}
</script>

<section aria-label="Profile">
	<div class="relative aspect-3/1 w-full recess">
		{#if !mine}
			<IconButton
				label="Back"
				size="sm"
				variant="secondary"
				class="absolute top-[calc(0.75rem+env(safe-area-inset-top))] left-3 z-10 rounded-full"
				onclick={goBack}><Icon img={ArrowLeft} size={17} /></IconButton
			>
		{/if}
		{#if profile.banner && !hideMedia}
			<button
				type="button"
				class="block size-full cursor-pointer"
				aria-label="View banner"
				onclick={() => showPhotos([{ src: profile.banner! }])}
			>
				<img src={profile.banner} alt="" class="size-full object-cover" />
			</button>
		{/if}
	</div>

	<div class="px-4 pb-3">
		<div class="flex items-start justify-between gap-3">
			<button
				type="button"
				class="relative z-10 -mt-10 cursor-pointer rounded-full ring-4 ring-base-50 dark:ring-base-925"
				aria-label="View avatar"
				disabled={!profile.avatar || hideMedia}
				onclick={() => showPhotos([{ src: profile.avatar! }])}
			>
				<Avatar {name} src={hideMedia ? undefined : profile.avatar} size={84} />
			</button>
			<div class="flex items-center gap-2 pt-3">
				{#if mine}
					<Button size="sm" variant="secondary" onclick={() => (editing = true)}
						>Edit profile</Button
					>
				{:else}
					{#if canMessage}
						<IconButton label="Message" size="sm" variant="secondary" onclick={message}>
							<Icon img={MessageCircle} size={17} />
						</IconButton>
					{/if}
					{#if canNotify}
						<Menu
							label="Notify me of"
							items={notifyChoices.map(({ label, post, reply }) => ({
								label,
								checked: shadow.activity.post === post && shadow.activity.reply === reply,
								onselect: () => setActivitySubscription(profile, { post, reply })
							}))}
						>
							{#snippet trigger({ props })}
								<IconButton
									{...props}
									label={notified ? 'Post notifications on' : 'Post notifications'}
									size="sm"
									variant="secondary"
									class={notified ? 'action' : ''}
								>
									<Icon img={notified ? BellRing : Bell} size={17} />
								</IconButton>
							{/snippet}
						</Menu>
					{/if}
					<FollowButton {profile} />
				{/if}
				<Menu
					label="Profile actions"
					items={[
						{ label: 'Share', icon: Share, onselect: () => share(href) },
						{
							label: 'Copy link',
							icon: Link,
							onselect: () => copy(new URL(href, location.origin).toString(), 'Link copied')
						},
						{
							label: 'Search posts',
							icon: Search,
							href: `/search?q=${encodeURIComponent(`from:${profile.handle} `)}`
						},
						session.signedIn && {
							label: 'Add to lists',
							icon: ListPlus,
							separated: true,
							onselect: () => (listing = true)
						},
						session.signedIn &&
							!mine && {
								label: shadow.muted ? 'Unmute account' : 'Mute account',
								icon: VolumeX,
								onselect: () => toggleMute(profile)
							},
						session.signedIn &&
							!mine && {
								label: shadow.blocking ? 'Unblock account' : 'Block account',
								icon: Ban,
								onselect: () => {
									if (shadow.blocking || confirm(`Block @${profile.handle}?`))
										void toggleBlock(profile);
								}
							},
						!mine && {
							label: 'Report account',
							icon: Flag,
							onselect: () =>
								openReport({ $type: 'com.atproto.admin.defs#repoRef', did: profile.did }, href)
						}
					]}
				>
					{#snippet trigger({ props })}
						<IconButton {...props} label="More" size="sm" variant="secondary">
							<Icon img={Ellipsis} size={17} />
						</IconButton>
					{/snippet}
				</Menu>
			</div>
		</div>

		<h1 class="mt-2 text-2xl leading-tight font-semibold tracking-tight wrap-anywhere">
			<bdi>{name}</bdi>
		</h1>
		<p class="mt-0.5 flex flex-wrap items-center gap-2 text-sm muted">
			<span class="wrap-anywhere">@{profile.handle}</span>
			{#if shadow.followedBy}<Badge>Follows you</Badge>{/if}
			{#if shadow.muted}<Badge>Muted</Badge>{/if}
			{#if shadow.blocking}<Badge>Blocked</Badge>{/if}
		</p>

		<!-- A profile seeded from a list has no counts yet; keep their place. -->
		<div
			class="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-sm {profile.followsCount === undefined
				? 'invisible'
				: ''}"
		>
			<a href="{href}/followers" class="hover:underline">
				<span class="font-semibold">{compact(shadow.followersCount)}</span>
				<span class="muted">followers</span>
			</a>
			<a href="{href}/follows" class="hover:underline">
				<span class="font-semibold">{compact(profile.followsCount)}</span>
				<span class="muted">following</span>
			</a>
			<span>
				<span class="font-semibold">{compact(profile.postsCount)}</span>
				<span class="muted">posts</span>
			</span>
		</div>

		{#if view.blurs.length || (settings.showLabels && (view.alerts.length || view.informs.length))}
			<p class="mt-2.5 text-xs muted">
				{[...view.blurs, ...(settings.showLabels ? [...view.alerts, ...view.informs] : [])]
					.map(causeLabel)
					.join(' · ')}
			</p>
		{/if}

		{#if profile.description}
			<Text text={profile.description} detect class="mt-2.5 text-[15px] leading-snug" />
		{/if}

		{#if links.length}
			<ul class="mt-3 flex flex-wrap gap-2" aria-label="Links">
				{#each links as link (link.url)}
					<li class="max-w-full min-w-0">
						<Button
							href={link.url}
							target="_blank"
							rel="noopener noreferrer nofollow ugc"
							variant="secondary"
							size="sm"
							class="max-w-full"
						>
							<span class="truncate">{link.title || new URL(link.url).hostname}</span>
						</Button>
					</li>
				{/each}
			</ul>
		{/if}

		{#if !mine && profile.viewer?.knownFollowers?.count}
			<a href="{href}/known-followers" class="mt-2.5 block text-sm muted hover:underline">
				Followed by
				{profile.viewer.knownFollowers.followers
					.slice(0, 2)
					.map((f) => f.displayName || f.handle)
					.join(', ')}{profile.viewer.knownFollowers.count > 2
					? ` and ${profile.viewer.knownFollowers.count - 2} others you follow`
					: ''}
			</a>
		{/if}
	</div>
</section>

{#if mine}<EditProfile bind:open={editing} {profile} onsaved={onchanged} />{/if}
{#if session.signedIn}<ListMembership bind:open={listing} subject={profile} />{/if}
