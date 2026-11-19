<script lang="ts">
	import type { AppBskyActorDefs } from '@atcute/bluesky';
	import { afterNavigate } from '$app/navigation';
	import { Badge } from '@atmo-dev/kit';
	import { profileQuery } from '#lib/prefetch.js';
	import { cached, prefetch } from '#lib/state/query.svelte.js';
	import { profileState } from '#lib/state/shadow.svelte.js';
	import { compact, displayName } from '#lib/util/format.js';
	import { profileHref } from '#lib/util/uri.js';
	import FollowButton from './FollowButton.svelte';
	import Text from './Text.svelte';
	import UserAvatar from './UserAvatar.svelte';

	// One card for the whole app: resting the mouse on any link to a profile (a name, a
	// picture, a mention) shows who that is. It opens once the profile is there, not empty.
	const REST = 450;
	const LEAVE = 200;
	const WIDTH = 320;

	type Detailed = AppBskyActorDefs.ProfileViewDetailed;
	let shown = $state.raw<{
		link: HTMLElement;
		box: DOMRect;
		profile: Detailed;
	}>();
	let height = $state(0);
	let opening: ReturnType<typeof setTimeout> | undefined;
	let closing: ReturnType<typeof setTimeout> | undefined;
	let waiting: HTMLElement | null = null;

	function close() {
		clearTimeout(opening);
		clearTimeout(closing);
		waiting = null;
		shown = undefined;
	}
	/** The account a link leads to, when it leads to a profile itself and not a page under it. */
	function actorOf(link: HTMLAnchorElement) {
		const parts = link.pathname.split('/').filter(Boolean);
		if (parts.length !== 2 || parts[0] !== 'profile') return;
		// Not for the profile being looked at, nor from the navigation.
		if (link.pathname === location.pathname || link.closest('nav, [data-hover-card]')) return;
		return decodeURIComponent(parts[1]);
	}
	function rest(link: HTMLAnchorElement, actor: string) {
		clearTimeout(opening);
		waiting = link;
		opening = setTimeout(async () => {
			const found =
				(await prefetch(...profileQuery(actor))) ?? cached<Detailed>(`profile:${actor}`);
			if (waiting !== link || !link.isConnected || !found) return;
			waiting = null;
			height = 0;
			shown = { link, box: link.getBoundingClientRect(), profile: found };
		}, REST);
	}

	$effect(() => {
		const over = (event: PointerEvent) => {
			if (event.pointerType !== 'mouse') return;
			const target = event.target as Element | null;
			if (target?.closest?.('[data-hover-card]')) return void clearTimeout(closing);
			const link = target?.closest?.<HTMLAnchorElement>('a[href^="/profile/"]');
			const actor = link && actorOf(link);
			if (link && actor) {
				clearTimeout(closing);
				if (shown?.link !== link && waiting !== link) rest(link, actor);
				return;
			}
			// Off the link: stop waiting, and give the pointer a moment to reach the card.
			clearTimeout(opening);
			waiting = null;
			if (shown) {
				clearTimeout(closing);
				closing = setTimeout(close, LEAVE);
			}
		};
		// A press is a click on its way, and a scroll would leave the card floating.
		const down = (event: Event) => {
			if (!(event.target as Element | null)?.closest?.('[data-hover-card]')) close();
		};
		const key = (event: KeyboardEvent) => event.key === 'Escape' && close();
		document.addEventListener('pointerover', over, { passive: true });
		document.addEventListener('pointerdown', down, { capture: true, passive: true });
		document.addEventListener('scroll', close, { capture: true, passive: true });
		document.addEventListener('keydown', key);
		document.documentElement.addEventListener('pointerleave', close);
		return () => {
			document.removeEventListener('pointerover', over);
			document.removeEventListener('pointerdown', down, { capture: true });
			document.removeEventListener('scroll', close, { capture: true });
			document.removeEventListener('keydown', key);
			document.documentElement.removeEventListener('pointerleave', close);
			close();
		};
	});
	afterNavigate(close);

	// Under the link, or above it when there is no room below; never off the sides.
	let style = $derived.by(() => {
		if (!shown) return '';
		const { box } = shown;
		const width = Math.min(WIDTH, innerWidth - 16);
		const below = box.bottom + 6;
		const top =
			height && below + height > innerHeight - 8 ? Math.max(8, box.top - 6 - height) : below;
		const left = Math.max(8, Math.min(box.left, innerWidth - width - 8));
		return `left:${left}px;top:${top}px;width:${width}px`;
	});
</script>

{#if shown}
	{@const profile = shown.profile}
	{@const state = profileState(profile)}
	{@const known = profile.viewer?.knownFollowers}
	<div
		data-hover-card
		role="group"
		aria-label="{displayName(profile)}'s profile"
		bind:offsetHeight={height}
		{style}
		class="fixed z-50 rounded-panel border line page p-4 shadow-lg {height ? '' : 'invisible'}"
	>
		<div class="flex items-start justify-between gap-3">
			<UserAvatar {profile} size={56} />
			<FollowButton {profile} />
		</div>
		<a href={profileHref(profile)} class="mt-2 block">
			<span class="block truncate font-semibold hover:underline">{displayName(profile)}</span>
			<span class="flex items-center gap-2 text-sm muted">
				<span class="truncate">@{profile.handle}</span>
				{#if state.followedBy}<Badge class="shrink-0">Follows you</Badge>{/if}
			</span>
		</a>
		{#if !state.blocking && !state.blockedBy}
			{#if profile.followsCount !== undefined}
				<p class="mt-2 flex gap-4 text-sm">
					<a href="{profileHref(profile)}/followers" class="hover:underline">
						<span class="font-semibold">{compact(state.followersCount)}</span>
						<span class="muted">followers</span>
					</a>
					<a href="{profileHref(profile)}/follows" class="hover:underline">
						<span class="font-semibold">{compact(profile.followsCount)}</span>
						<span class="muted">following</span>
					</a>
				</p>
			{/if}
			{#if profile.description?.trim()}
				<Text
					text={profile.description.trim()}
					detect
					blocks={false}
					class="mt-2 line-clamp-4 text-sm leading-snug"
				/>
			{/if}
			{#if known?.count}
				<p class="mt-2 text-xs muted">
					Followed by {known.followers
						.slice(0, 2)
						.map((follower) => follower.displayName || follower.handle)
						.join(', ')}{known.count > 2 ? ` and ${known.count - 2} others you follow` : ''}
				</p>
			{/if}
		{/if}
	</div>
{/if}
