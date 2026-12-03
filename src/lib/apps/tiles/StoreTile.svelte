<script lang="ts">
	import { session } from '#lib/state/session.svelte.js';
	import { currentAuthor } from '#lib/state/shadow.svelte.js';
	import { settings } from '#lib/state/ui.svelte.js';
	import { compact, plural } from '#lib/util/format.js';
	import { whenNear } from '#lib/util/near.js';
	import { isAppOn } from '../enabled.js';
	import { storeEntry } from './entry.js';
	import { tiles } from './index.js';
	import { accountOf } from './accounts.svelte.js';
	import { tileHref } from './record.js';
	import type { StoreApp } from './store.js';
	import TileIcon from './TileIcon.svelte';
	import TileInstallButton from './TileInstallButton.svelte';

	// One mini-app from the store's lists. Its author is looked up once the row comes near the
	// window; nothing of it is shown before that answer and the reader's label settings are in.
	let { app }: { app: StoreApp } = $props();

	let near = $state(false);
	// Undefined while looked up, null when that failed: the lookups a mini-app card makes,
	// gathered with the others that come near and paced.
	// Not before the reader's label preferences are in: until then the app view is asked
	// without the labelers they subscribe to, and its answer would be kept for the session.
	let author = $derived(near && session.prefsReady ? accountOf(app.pointer.did) : undefined);
	let entry = $derived(
		storeEntry(app, {
			author: author ? currentAuthor(author) : undefined,
			failed: author === null,
			ready: session.prefsReady,
			options: session.moderation
		})
	);
	let installs = $derived(`${compact(app.installs)} ${plural(app.installs, 'install')}`);
	const row = 'flex min-h-18 items-center gap-3 px-4 py-2';
</script>

{#if entry.kind !== 'hidden'}
	<li
		data-store-tile={app.pointer.uri}
		data-entry={entry.kind}
		{@attach whenNear(() => (near = true))}
	>
		{#if entry.kind === 'shown'}
			<div class="{row} relative hover:bg-base-100/60 dark:hover:bg-base-900/40">
				<a
					href={tileHref(app.pointer, entry.handle)}
					class="flex min-w-0 flex-1 items-center gap-3 outline-offset-2 before:absolute before:inset-0 focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300"
				>
					<TileIcon src={entry.icon ?? entry.screenshot} size={52} />
					<span class="min-w-0">
						<span class="block truncate font-medium">{entry.name}</span>
						<span class="flex gap-1 text-sm muted">
							<span class="truncate">{entry.author}</span>
							<span class="shrink-0">· {installs}</span>
						</span>
					</span>
				</a>
				{#if isAppOn(settings.appsOff, tiles)}
					<TileInstallButton pointer={app.pointer} size={20} class="relative size-10" />
				{/if}
			</div>
		{:else}
			<div class={row} aria-busy={entry.kind === 'pending'}>
				<span class="opacity-50"><TileIcon size={52} /></span>
				<span class="min-w-0 text-sm muted">
					{#if entry.kind === 'covered'}
						<span class="block truncate">{entry.reason}</span>
						<span class="block truncate">{installs}</span>
					{/if}
				</span>
			</div>
		{/if}
	</li>
{/if}
