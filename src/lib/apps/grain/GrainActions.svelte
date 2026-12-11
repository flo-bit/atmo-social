<script lang="ts">
	import { Button, Icon, Modal, Textarea } from '@atmo-dev/kit';
	import { Heart, MessageCircle, RefreshCw } from '@sketchyicons/svelte';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';
	import { compact } from '#lib/util/format.js';
	import { filled } from '#lib/util/icons.js';
	import { profileHref } from '#lib/util/uri.js';
	import { galleryActions, validComment, visibleComment } from './actions.svelte.js';
	import type { GrainGallery } from './api.js';

	let { gallery }: { gallery: GrainGallery } = $props();
	let actions = $derived(session.did ? galleryActions(gallery.uri, session.did) : null);
	let dialog = $state<ReturnType<typeof galleryActions> | null>(null);
	let open = $state(false);
	let draft = $state('');
	const button =
		'-m-1.5 flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full p-1.5 transition-transform duration-75 active:scale-90 motion-reduce:transition-none hover:text-base-950 dark:hover:text-base-50 focus-visible:outline-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300';

	function watch(node: HTMLElement) {
		const state = actions;
		if (!state) return;
		const release = state.retain();
		const observer = new IntersectionObserver(([entry]) => {
			if (!entry.isIntersecting) return;
			observer.disconnect();
			// Failed prefetch is retried on interaction, never a toast while scrolling.
			void state.load().catch(() => {});
		});
		observer.observe(node);
		return () => {
			observer.disconnect();
			release();
		};
	}

	function comments() {
		if (!session.require() || !actions) return;
		if (dialog !== actions) draft = '';
		dialog = actions;
		open = true;
		void actions.comments();
	}
	async function like() {
		if (!session.require() || !actions) return;
		if (!actions.ready) return;
		const error = await actions.setFavorite(!actions.favorite);
		if (error) toast(error);
	}
	async function retry() {
		const state = actions;
		try {
			await state?.load();
		} catch {
			if (state?.active) toast('Couldn’t load gallery likes. Try again.');
		}
	}
	async function submit() {
		const state = actions;
		if (state && (await state.comment(draft)) && state === actions) draft = '';
	}
</script>

<div data-no-nav class="flex items-center justify-around gap-3 text-[13px]" {@attach watch}>
	<button
		type="button"
		class="{button} muted"
		aria-label={actions?.ready ? `Gallery comments (${actions.count})` : 'Gallery comments'}
		aria-haspopup="dialog"
		onclick={comments}
	>
		<Icon img={MessageCircle} size={17} />
		{#if actions?.count}<span>{compact(actions.count)}</span>{/if}
	</button>
	{#if actions && !actions.ready}
		<button
			type="button"
			class="{button} muted disabled:cursor-default disabled:opacity-40"
			aria-label={actions.summaryFailed ? 'Retry loading gallery likes' : 'Loading gallery likes'}
			aria-busy={!actions.summaryFailed}
			disabled={!actions.summaryFailed}
			onclick={retry}
		>
			<Icon img={actions.summaryFailed ? RefreshCw : Heart} size={17} />
		</button>
	{:else}
		<button
			type="button"
			class="{button} {actions?.favorite ? 'action' : 'muted'}"
			aria-label={actions?.ready ? `Like gallery (${actions.likes})` : 'Like gallery'}
			aria-pressed={!!actions?.favorite}
			disabled={actions?.liking}
			onclick={like}
		>
			<Icon img={actions?.favorite ? filled(Heart) : Heart} size={17} />
			{#if actions?.likes}<span>{compact(actions.likes)}</span>{/if}
		</button>
	{/if}
</div>

{#if actions && actions === dialog}
	<Modal bind:open title="Gallery comments" dismissible={!actions.posting}>
		<div data-no-nav class="grid gap-3">
			{#each actions.refreshFailed ? [] : actions.rows.filter(visibleComment) as row (row.uri)}
				<div class="min-w-0 text-sm wrap-anywhere">
					<a class="font-medium hover:underline" href={profileHref(row.author)}>
						@{row.author.handle}
					</a>
					<p class="whitespace-pre-wrap">{row.text}</p>
				</div>
			{:else}
				{#if actions.loaded && !actions.loading && !actions.refreshFailed}<p class="text-sm muted">
						No comments to show
					</p>{/if}
			{/each}
			{#if actions.error}<p role="alert" class="text-sm">{actions.error}</p>{/if}
			{#if actions.loading}
				<p role="status" class="text-sm muted">Loading comments…</p>
			{:else if actions.refreshFailed || actions.cursor}
				<Button
					variant="secondary"
					size="sm"
					disabled={actions.posting}
					onclick={() => actions?.comments(!actions.refreshFailed)}
				>
					{actions.refreshFailed ? 'Try again' : 'Load more'}
				</Button>
			{/if}
			{#if actions.loaded && !actions.refreshFailed}
				<Textarea
					bind:value={draft}
					aria-label="Public comment"
					placeholder="Add a public comment…"
					disabled={actions.posting}
					rows={3}
				/>
				<div class="flex items-center justify-end gap-3">
					{#if draft.trim() && !validComment(draft.trim())}<span class="text-sm muted" role="alert">
							Comment too long (300 characters max)
						</span>{/if}
					<Button
						size="sm"
						disabled={!validComment(draft.trim()) || actions.loading || actions.posting}
						onclick={submit}
					>
						{actions.posting ? 'Posting…' : 'Post'}
					</Button>
				</div>
			{/if}
		</div>
	</Modal>
{/if}
