<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Avatar, Button, defaultLinkEmbeds } from '@atmo-dev/kit';
	import { ArticleView, PublicationIcon, imageCid, publicationUrl } from '@atmo-dev/kit/articles';
	import { linkEmbeds } from '#lib/apps/index.js';
	import { coverSize, loadBody, loadPost } from '#lib/apps/blog/api.js';
	import { authorOf, authorQuery } from '#lib/apps/blog/author.js';
	import Comments from '#lib/apps/blog/Comments.svelte';
	import { commentsPost } from '#lib/apps/blog/comments.js';
	import { COVER_SIZES, blobImage, firstImage, imageUrl } from '#lib/apps/blog/images.js';
	import { hostOf, staysHere } from '#lib/apps/blog/links.js';
	import { blogVerdict, revealed } from '#lib/apps/blog/moderation.js';
	import { showsText } from '#lib/apps/blog/records.js';
	import MathStyles from '#lib/apps/blog/MathStyles.svelte';
	import StandardBody from '#lib/apps/blog/StandardBody.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { postHref, profileHref } from '#lib/util/uri.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let clicked = $derived.by(() => (void rkey, false));

	// The author as the app view answers for this reader, asked first: nothing of the post is
	// shown, none of its pictures asked for, and the author's own server not contacted, before
	// that is known. A lookup that failed is not known.
	let lookup = $derived(query(...authorQuery(actor)));
	let author = $derived(lookup.data ?? undefined);
	let account = $derived(blogVerdict(authorOf(lookup), session.moderation));
	let loaded = $derived(
		revealed(account, clicked)
			? query(`blog:post:${actor}/${rkey}`, () => loadPost(actor, rkey))
			: undefined
	);
	let data = $derived(loaded?.data);
	let post = $derived(data?.post);
	let publication = $derived(data?.publication);
	let site = $derived(post ? hostOf(post.url) : '');
	// With the post: what its author declared about it, and that it is this account's.
	let verdict = $derived(
		post ? blogVerdict(authorOf(lookup), session.moderation, post.labels, post.did) : account
	);
	let open = $derived(revealed(verdict, clicked));
	let handle = $derived(author?.handle ?? data?.account.handle ?? post?.did ?? actor);

	// The author's opt-out and the format decide whether the text is shown at all.
	let shown = $derived(!!data && showsText(data.post, data.inline));
	let text = $derived(
		data && open && shown
			? query(`blog:body:${data.post.did}/${rkey}`, () => loadBody(data))
			: undefined
	);
	let body = $derived(text?.data?.body);
	let sizes = $derived(text?.data?.sizes ?? {});
	// Measuring the cover loads it, so that waits for the verdict too.
	let measured = $derived(
		post?.cover && open
			? query(`blog:cover:${post.did}/${post.cover}`, () => coverSize(post.did, post.cover!))
			: undefined
	);

	// The cover is what is seen first: it loads first.
	let cover = $derived(
		post?.cover && open && measured?.data !== undefined
			? blobImage(post.did, post.cover, measured.data ?? undefined, {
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
	// Comments are under a post whose text is read here; otherwise a link leads to them.
	let announcement = $derived(post ? commentsPost(post.did, post.bskyPost) : null);
	let commented = $derived(shown && !!body && !!announcement);
	let hasMath = $derived(!!body && Object.keys(body.math).length > 0);
	// Links on their own line as what they point to: this app's, then the kit's.
	const embeds = [...linkEmbeds, ...defaultLinkEmbeds];

	// Mentions and embedded posts link to bsky.app, whose profile paths are this app's too.
	function stay(event: MouseEvent) {
		const link = (event.target as Element | null)?.closest?.('a[href^="https://bsky.app/"]');
		if (!(link instanceof HTMLAnchorElement) || event.metaKey || event.ctrlKey || event.shiftKey)
			return;
		const here = staysHere(link.href);
		if (!here) return;
		event.preventDefault();
		void goto(here);
	}
</script>

<PageHeader title={(open && post?.publicationName) || 'Blog'} />

<div
	class="mx-auto w-full max-w-2xl px-5 pt-8 pb-24 sm:px-6 sm:pt-12"
	data-blog-post={verdict.state}
>
	{#if verdict.state === 'pending'}
		<Spinner class="pt-16" />
	{:else if verdict.state === 'unknown'}
		<!-- Without the author's moderation nothing is shown. -->
		<div class="flex flex-col items-center gap-4 py-16 text-center">
			<p class="text-sm muted">Could not load this post</p>
			<Button variant="secondary" onclick={() => lookup.reload()}>Try again</Button>
		</div>
	{:else if verdict.state === 'hidden'}
		<p class="py-16 text-center text-sm muted">{verdict.reason}</p>
	{:else if !open}
		<div class="flex flex-col items-center gap-3 py-16 text-center">
			<p class="text-sm muted">{verdict.warning}</p>
			<Button variant="secondary" size="sm" onclick={() => (clicked = true)}>Show</Button>
		</div>
	{:else if data && post && publication}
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
							href={publication.url ?? publicationUrl(post.did, publication.rkey)}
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
					<Button class="mt-4" variant="secondary" onclick={() => text?.reload()}>Try again</Button>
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
			{#if post.bskyPost && !commented}
				<Button variant="ghost" href={postHref({ uri: post.bskyPost })}>Comments</Button>
			{/if}
		</div>
		{#if commented && announcement}
			{#key announcement.uri}<Comments post={announcement} />{/key}
		{/if}
	{:else if loaded?.error}
		<div class="flex flex-col items-center gap-4 py-16 text-center">
			<p class="text-sm muted">{loaded.error}</p>
			<Button variant="secondary" onclick={() => loaded?.reload()}>Try again</Button>
		</div>
	{:else if loaded?.data === null}
		<p class="py-16 text-center text-sm muted">Post not found</p>
	{:else}
		<Spinner class="pt-16" />
	{/if}
</div>

{#if hasMath}<MathStyles />{/if}
