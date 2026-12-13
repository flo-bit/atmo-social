<script lang="ts">
	import { untrack } from 'svelte';
	import { fade } from 'svelte/transition';
	import { MediaQuery } from 'svelte/reactivity';
	import { Icon } from '@atmo-dev/kit';
	import { Volume2, VolumeX, X } from '@sketchyicons/svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { chrome } from '#lib/state/ui.svelte.js';
	import { nextExpiry, nextPops, popsFrom, type Pop, type PopsSeen } from './chat-pops.js';
	import { channelHref } from './links.js';
	import { dock, end, streaming, watching, type Watched } from './watching.svelte.js';

	/**
	 * The stream left playing, in a corner of every screen but its own. `top`: the screen has
	 * a field at its bottom edge (a conversation), so the player stays clear of it at the top.
	 */
	let { top = false }: { top?: boolean } = $props();

	let watched = $derived(watching.current);
	// Until the channel page has taken the player over, even on that page (it may not, e.g.
	// behind a warning), the player stays here with its controls.
	let shown = $derived(!!watched && !watching.slot);

	// Another account's screens do not keep this one's stream.
	$effect(() => {
		const now = watched;
		if (now && now.viewer !== session.did) end(now);
	});
	// A stream that ended or stopped goes away by itself.
	$effect(() => {
		if (shown && watched && !streaming(watched)) end(watched);
	});
	// So does one that cannot be played (the player shows its error).
	function failed(node: HTMLElement) {
		const check = () => {
			if (watching.current && node.querySelector('[role=alert]')) end(watching.current);
		};
		const observer = new MutationObserver(check);
		observer.observe(node, { childList: true, subtree: true });
		return () => observer.disconnect();
	}

	// The video's own sound state, which the player can change by itself (started silently
	// when the browser refused sound).
	let muted = $state(false);
	function sound(node: HTMLElement) {
		const read = () => (muted = node.querySelector('video')?.muted ?? watching.muted);
		// Read again whenever the player is moved in.
		$effect(() => {
			if (shown) read();
		});
		node.addEventListener('volumechange', read, true);
		return () => node.removeEventListener('volumechange', read, true);
	}
	function toggleSound() {
		const video = watching.stage?.querySelector('video');
		if (!video) return void (watching.muted = !watching.muted);
		if (video.muted && !video.volume) video.volume = 1;
		video.muted = !video.muted;
	}

	// New chat messages, briefly, over the video: only those that come while it is here.
	let pops = $state.raw<Pop[]>([]);
	let tracked: { watched: Watched; state: PopsSeen } | null = null;
	$effect(() => {
		const now = watched;
		if (!now || !shown) {
			tracked = null;
			pops = [];
			return;
		}
		const messages = now.channel.messages;
		if (tracked?.watched !== now) tracked = { watched: now, state: popsFrom(messages) };
		const { state } = tracked;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const run = () => {
			const time = Date.now();
			const list = nextPops(
				untrack(() => pops),
				now.channel.messages,
				state,
				{
					allows: (did) => now.chat.allows(did),
					self: session.did,
					now: time
				}
			);
			pops = list;
			const next = nextExpiry(list);
			if (next !== undefined) timer = setTimeout(run, Math.max(0, next - time) + 20);
		};
		// Tracked: runs again when a sender is checked, or blocked or muted meanwhile.
		void now.chat.senders.size;
		run();
		return () => clearTimeout(timer);
	});

	// On a phone it follows the bottom bar down when that hides.
	const phone = new MediaQuery('(width < 40rem)', false);
	let lowered = $derived(phone.current && !top && chrome.hidden);
	const still = new MediaQuery('(prefers-reduced-motion: reduce)', false);
	let name = $derived(watched ? watched.profile.displayName?.trim() || watched.profile.handle : '');
	const control =
		'grid size-8 cursor-pointer place-items-center rounded-full bg-black/55 text-white hover:bg-black/75 focus-visible:outline-2 focus-visible:outline-white';
</script>

<aside
	aria-label={name ? `Live: ${name}` : undefined}
	data-mini-player
	data-no-swipe
	hidden={!shown}
	class="fixed z-40 aspect-video w-56 overflow-hidden rounded-ui bg-black shadow-lg ring-1 ring-black/10 transition-transform duration-200 motion-reduce:transition-none sm:w-80 dark:ring-white/10 {lowered
		? 'translate-y-[62px]'
		: ''} {top
		? 'top-[calc(3.5rem+0.75rem+env(safe-area-inset-top))] right-3'
		: 'bottom-[calc(62px+0.75rem+env(safe-area-inset-bottom))] left-3 sm:right-4 sm:bottom-21 sm:left-auto'}"
>
	<!-- The player is moved in here (`watching.svelte.ts`); its own controls are not shown. -->
	<div
		{@attach dock}
		{@attach sound}
		{@attach failed}
		inert
		class="pointer-events-none size-full [&_[data-part=controls]]:hidden [&_[role=status]]:hidden [&_button]:hidden"
	></div>
	{#if watched}
		<a
			href={channelHref(watched.profile.handle)}
			aria-label="{name}, live"
			class="absolute inset-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
		></a>
		<div class="absolute top-1.5 right-1.5 flex gap-1" data-mini-controls>
			<button
				type="button"
				class={control}
				aria-label={muted ? 'Unmute' : 'Mute'}
				onclick={toggleSound}
			>
				<Icon img={muted ? VolumeX : Volume2} size={16} />
			</button>
			<button type="button" class={control} aria-label="Close" onclick={() => end(watched)}>
				<Icon img={X} size={16} />
			</button>
		</div>
		<!-- Kept in place, so the last message fades out too. -->
		<ul
			class="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col gap-1 bg-linear-to-t from-black/75 to-transparent px-2 pt-6 pb-1.5 text-xs text-white transition-opacity duration-200 motion-reduce:transition-none {pops.length
				? ''
				: 'opacity-0'}"
			aria-live="polite"
		>
			{#each pops as pop (pop.message.uri)}
				{@const author = watched.chat.senders.get(pop.message.author.did) ?? pop.message.author}
				<li
					class="flex min-w-0 items-start gap-1.5"
					data-pop={pop.message.uri}
					transition:fade={{ duration: still.current ? 0 : 200 }}
				>
					<UserAvatar profile={author} size={16} link={false} class="mt-px" />
					<p class="line-clamp-2 min-w-0 leading-snug break-words">
						<span class="font-semibold">{author.handle}</span>
						{pop.message.record.text}
					</p>
				</li>
			{/each}
		</ul>
	{/if}
</aside>
