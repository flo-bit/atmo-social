<script lang="ts">
	import { Button, Modal } from '@atmo-dev/kit';
	import type { TilePointer } from '@atmo-dev/kit/tiles-data';
	import Spinner from '#lib/components/Spinner.svelte';
	import UserAvatar from '#lib/components/UserAvatar.svelte';
	import { profileListed, profileUi } from '#lib/moderation.js';
	import { session } from '#lib/state/session.svelte.js';
	import { currentAuthor } from '#lib/state/shadow.svelte.js';
	import { profileHref } from '#lib/util/uri.js';
	import { installs, openTile, type TileView } from './library.svelte.js';

	// What a mini-app is, without running it: its own words and screenshot, who made it, and
	// the way to open or uninstall it. One that cannot be shown says why, and can still be
	// uninstalled.
	let {
		open = $bindable(false),
		pointer,
		view
	}: { open?: boolean; pointer: TilePointer; view: TileView } = $props();

	// The author is named, with their picture, only when a list of accounts would show them as
	// they are: nothing of a blocked, muted, hidden or labelled one, and nothing under a warning.
	let author = $derived(
		view.author &&
			view.verdict.playable &&
			!view.verdict.warning &&
			session.prefsReady &&
			profileListed(currentAuthor(view.author), session.moderation) &&
			!profileUi(view.author, 'media', session.moderation).blurs.length
			? view.author
			: undefined
	);
	let installed = $derived(installs.installed(pointer.uri));
</script>

<Modal bind:open title={view.info?.name ?? 'Mini-app'}>
	<div class="grid gap-4" data-tile-details>
		{#if view.loading}
			<Spinner />
		{:else if view.unavailable}
			<p class="text-sm muted">{view.unavailable}</p>
		{:else}
			{#if view.screenshot}
				<img
					src={view.screenshot}
					alt=""
					class="aspect-[1.91/1] w-full rounded-ui border line object-cover"
				/>
			{/if}
			{#if view.info?.description}
				<p class="text-sm leading-relaxed wrap-anywhere">{view.info.description}</p>
			{/if}
		{/if}
		{#if author}
			<a
				href={profileHref(author)}
				class="flex min-w-0 items-center gap-2.5 hover-action"
				onclick={() => (open = false)}
			>
				<UserAvatar profile={author} size={36} link={false} />
				<span class="min-w-0">
					<span class="block truncate text-sm font-medium">
						{author.displayName || author.handle}
					</span>
					<span class="block truncate text-xs muted">@{author.handle}</span>
				</span>
			</a>
		{/if}
		<div class="flex flex-wrap justify-end gap-2">
			{#if view.failed}
				<Button variant="ghost" onclick={() => view.retry()}>Try again</Button>
			{/if}
			{#if installed}
				<Button
					variant="secondary"
					onclick={() => {
						open = false;
						void installs.uninstall(pointer.uri);
					}}
				>
					Uninstall
				</Button>
			{/if}
			{#if view.info && view.href}
				<Button
					href={view.href}
					data-slow-nav
					onclick={() => {
						open = false;
						openTile(pointer);
					}}
				>
					Open
				</Button>
			{/if}
		</div>
	</div>
</Modal>
