<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Avatar, Button, defaultLinkEmbeds } from '@atmo-dev/kit';
	import { ArticleView, PublicationIcon, imageCid } from '@atmo-dev/kit/articles';
	import { linkEmbeds } from '#lib/apps/index.js';
	import { loadBody, loadReaderPost } from '#lib/apps/blog/api.js';
	import { COVER_SIZES, blobImage, firstImage, imageUrl } from '#lib/apps/blog/images.js';
	import { hostOf } from '#lib/apps/blog/links.js';
	import { labelGate, showsText } from '#lib/apps/blog/records.js';
	import MathStyles from '#lib/apps/blog/MathStyles.svelte';
	import StandardBody from '#lib/apps/blog/StandardBody.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { profileUi } from '#lib/moderation.js';
	import { profileQuery } from '#lib/prefetch.js';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { postHref, profileHref } from '#lib/util/uri.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let loaded = $derived(query(`blog:post:${actor}/${rkey}`, () => loadReaderPost(actor, rkey)));
	let data = $derived(loaded.data);
	let post = $derived(data?.post);
	let publication = $derived(data?.publication);
	let site = $derived(post ? hostOf(post.url) : '');
	/** Made in another app; its own site is where it lives. */
	let elsewhere = $derived(!!publication?.url);
	// The author's opt-out and the format decide whether the text is shown at all.
	let shown = $derived(!!data && showsText(data.post, elsewhere, data.inline));
	let text = $derived(
		data && shown ? query(`blog:body:${data.post.did}/${rkey}`, () => loadBody(data)) : undefined
	);
	let body = $derived(text?.data?.body);
	let sizes = $derived(text?.data?.sizes ?? {});

	let profile = $derived(data ? query(...profileQuery(data.post.did)) : undefined);
	let author = $derived(profile?.data);
	let handle = $derived(author?.handle ?? data?.account.handle ?? post?.did ?? actor);
	let blocked = $derived(!!author?.viewer?.blocking || !!author?.viewer?.blockedBy);

	// What the author declared about the post, and what the reader's moderation says of them.
	let gate = $derived.by(() => {
		const own = labelGate(post?.labels ?? []);
		if (own.action !== 'allow' || !author) return own;
		const ui = profileUi(author, 'view', session.moderation);
		return ui.blurs.length || ui.alerts.length
			? { action: 'warn' as const, reasons: ['This account is labeled'] }
			: own;
	});
	let revealed = $derived.by(() => (void rkey, false));

	// The cover is what is seen first: it loads first.
	let cover = $derived(
		post?.cover
			? blobImage(post.did, post.cover, data?.coverSize, {
					sizes: COVER_SIZES,
					loading: 'eager',
					fetchpriority: 'high'
				})
			: undefined
	);
	// Without one, the text's first image does, when it comes before much else.
	let lead = $derived(cover || body?.kind !== 'markdown' ? undefined : firstImage(body.content));
	const imageSrc = (url: string) => {
		const cid = imageCid(url);
		if (!post || body?.kind !== 'markdown' || !cid || !body.images.includes(cid)) return undefined;
		return blobImage(
			post.did,
			cid,
			sizes[cid],
			url === lead ? { loading: 'eager', fetchpriority: 'high' } : {}
		);
	};
	let hasMath = $derived(!!body && Object.keys(body.math).length > 0);
	// Links on their own line as what they point to: this app's, then the kit's.
	const embeds = [...linkEmbeds, ...defaultLinkEmbeds];

	// Mentions and embedded posts link to bsky.app, whose paths are this app's too.
	function stay(event: MouseEvent) {
		const link = (event.target as Element | null)?.closest?.('a[href^="https://bsky.app/"]');
		if (!(link instanceof HTMLAnchorElement) || event.metaKey || event.ctrlKey || event.shiftKey)
			return;
		event.preventDefault();
		const url = new URL(link.href);
		void goto(url.pathname + url.search);
	}
</script>

<PageHeader title={post?.publicationName ?? 'Blog'} />

{#if data && post && publication}
	<div class="mx-auto w-full max-w-2xl px-5 pt-8 pb-24 sm:px-6 sm:pt-12">
		{#if gate.action === 'hide' || blocked}
			<p class="py-16 text-center text-sm muted">This post is not available.</p>
		{:else if gate.action === 'warn' && !revealed}
			<h1 class="text-2xl font-semibold tracking-tight text-balance">{post.title}</h1>
			<p class="mt-2 muted">{gate.reasons.join(', ')}</p>
			<Button class="mt-5" onclick={() => (revealed = true)}>Show post</Button>
		{:else}
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
			<div onclick={stay}>
				<ArticleView
					article={post}
					content={body?.kind === 'markdown' ? body.content : undefined}
					subtitle={post.description}
					{cover}
					{imageSrc}
					code={body?.code}
					math={body?.math}
					{embeds}
				>
					{#snippet byline()}
						<span class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5">
							<a
								href={publication.url ?? post.url}
								target="_blank"
								rel="noopener noreferrer"
								class="inline-flex min-w-0 items-center gap-2 rounded-sm font-medium hover:underline"
							>
								{#if publication.icon}
									<PublicationIcon
										name={publication.name}
										src={imageUrl(post.did, publication.icon, 'icon')}
										size={28}
									/>
								{/if}
								<span class="truncate">{publication.name}</span>
							</a>
							<span class="muted">by</span>
							<a
								href={profileHref(handle)}
								class="inline-flex min-w-0 items-center gap-2 rounded-sm font-medium hover:underline"
							>
								<Avatar name={handle} src={author?.avatar} size={24} />
								<span class="truncate">{author?.displayName || handle}</span>
							</a>
						</span>
					{/snippet}
					{#if !shown}
						<p class="muted">
							{data.inline === 'here' && post.readable
								? 'The author has this post read on its own site.'
								: 'This post can only be read on its own site.'}
						</p>
					{:else if text?.error}
						<p class="text-sm muted">{text.error}</p>
						<Button class="mt-4" variant="secondary" onclick={() => text?.reload()}
							>Try again</Button
						>
					{:else if !text?.data && text?.data !== null}
						<Spinner />
					{:else if !body}
						<p class="muted">This post can only be read on its own site.</p>
					{:else if body.kind === 'external'}
						{#if body.incomplete}
							<p class="mb-8 text-sm muted">Parts of this post only show on {site}.</p>
						{/if}
						<StandardBody
							document={body.document}
							baseUrl={post.url}
							{sizes}
							lead={cover ? undefined : body.lead}
							math={body.math}
							code={body.code}
							{embeds}
						/>
					{/if}
				</ArticleView>
			</div>

			<div class="mt-14 flex flex-wrap items-center gap-3">
				<Button
					variant={shown && body ? 'secondary' : 'primary'}
					href={post.url}
					target="_blank"
					rel="noopener noreferrer">Read on {site} ↗</Button
				>
				{#if post.bskyPost}
					<Button variant="ghost" href={postHref({ uri: post.bskyPost })}>Comments</Button>
				{/if}
			</div>
		{/if}
	</div>
{:else if loaded.error}
	<div class="flex flex-col items-center gap-4 px-6 py-16 text-center">
		<p class="text-sm muted">{loaded.error}</p>
		<Button variant="secondary" onclick={() => loaded.reload()}>Try again</Button>
	</div>
{:else if loaded.data === null}
	<p class="px-6 py-16 text-center text-sm muted">Post not found</p>
{:else}
	<Spinner class="pt-24" />
{/if}

{#if hasMath}<MathStyles />{/if}
