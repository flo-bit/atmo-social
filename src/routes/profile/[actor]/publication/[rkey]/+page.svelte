<script lang="ts">
	import { avatarThumb } from '#lib/util/avatar.js';
	import { page } from '$app/state';
	import { Avatar, Button } from '@atmo-dev/kit';
	import { PublicationIcon, publicationUrl } from '@atmo-dev/kit/articles';
	import {
		loadInline,
		loadPublication,
		publicationPaused,
		publicationPosts
	} from '#lib/apps/blog/api.js';
	import { isBridged } from '#lib/apps/blog/records.js';
	import { authorOf, authorQuery } from '#lib/apps/blog/author.js';
	import { imageUrl } from '#lib/apps/blog/images.js';
	import { hostOf } from '#lib/apps/blog/links.js';
	import { UNAVAILABLE, blogVerdict, revealed } from '#lib/apps/blog/moderation.js';
	import PostRow from '#lib/apps/blog/PostRow.svelte';
	import SubscribeButton from '#lib/apps/blog/SubscribeButton.svelte';
	import { publicationUri } from '#lib/apps/blog/subscriptions.svelte.js';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { profileHref } from '#lib/util/uri.js';

	let actor = $derived(page.params.actor!);
	let rkey = $derived(page.params.rkey!);
	let clicked = $derived.by(() => (void actor, void rkey, false));

	// As in the reader: the author as the app view answers for this reader comes first. Nothing
	// of the publication is shown, and the author's own server is not asked, before that is
	// known; a lookup that failed is not known.
	let lookup = $derived(query(...authorQuery(actor)));
	let author = $derived(lookup.data ?? undefined);
	let account = $derived(blogVerdict(authorOf(lookup), session.moderation));
	// Bridged accounts are not blogs here: known from the lookup, nothing more is asked.
	let bridged = $derived(!!author && isBridged(author.handle, undefined));
	let loaded = $derived(
		revealed(account, clicked) && !bridged
			? query(`blog:publication:${actor}/${rkey}`, () => loadPublication(actor, rkey))
			: undefined
	);
	let data = $derived(loaded?.data);
	let publication = $derived(data?.publication);
	// With the record: what its author declared about it, and that it is this account's.
	let verdict = $derived(
		data
			? blogVerdict(authorOf(lookup), session.moderation, data.labels, data.account.did)
			: account
	);
	let open = $derived(revealed(verdict, clicked));
	// Shown after a click, the account's pictures stay out, as on its profile.
	let covered = $derived(verdict.state === 'shown' && (verdict.covered || verdict.muted));
	let did = $derived(data?.account.did);
	let handle = $derived(author?.handle ?? data?.account.handle ?? did ?? actor);
	let site = $derived(
		publication && did ? (publication.url ?? publicationUrl(did, publication.rkey)) : undefined
	);
	let posts = $derived(open && did && publication ? publicationPosts(did, rkey) : undefined);
	let stalled = $derived(!!did && publicationPaused(did, rkey));
	// One answer for the whole list: whether this author has their posts read on their own site.
	let inline = $derived(
		open && data
			? query(`blog:inline:${data.account.did}`, () => loadInline(data.account))
			: undefined
	);
</script>

<PageHeader title="Publication" />

<div data-blog-publication={verdict.state}>
	{#if verdict.state === 'pending'}
		<Spinner class="pt-16" />
	{:else if verdict.state === 'unknown'}
		<!-- Without the author's moderation nothing is shown. -->
		<div class="flex flex-col items-center gap-4 px-6 py-16 text-center">
			<p class="text-sm muted">Could not load this publication</p>
			<Button variant="secondary" onclick={() => lookup.reload()}>Try again</Button>
		</div>
	{:else if verdict.state === 'hidden'}
		<p class="px-6 py-16 text-center text-sm muted">
			{verdict.reason === UNAVAILABLE ? 'This publication is not available' : verdict.reason}
		</p>
	{:else if !open}
		<div class="flex flex-col items-center gap-3 px-6 py-16 text-center">
			<p class="text-sm muted">{verdict.warning}</p>
			<Button variant="secondary" size="sm" onclick={() => (clicked = true)}>Show</Button>
		</div>
	{:else if data && publication && did && site}
		<div class="border-b line px-4 py-5">
			<div class="flex items-start gap-3">
				<PublicationIcon
					name={publication.name}
					src={publication.icon && !covered ? imageUrl(did, publication.icon, 'icon') : undefined}
					size={56}
				/>
				<div class="min-w-0 flex-1">
					<h2 class="text-xl leading-tight font-semibold wrap-anywhere">{publication.name}</h2>
					<a
						href={profileHref(handle)}
						class="mt-1.5 inline-flex max-w-full items-center gap-1.5 text-sm hover-action muted"
					>
						<Avatar
							name={handle}
							src={covered ? undefined : avatarThumb(author?.avatar)}
							size={18}
						/>
						<span class="truncate">{author?.displayName || handle}</span>
					</a>
				</div>
				{#if did !== session.did}
					<SubscribeButton publication={publicationUri(did, publication.rkey)} />
				{/if}
			</div>
			{#if publication.description}
				<p class="mt-3 text-[15px] leading-snug wrap-anywhere whitespace-pre-line">
					{publication.description}
				</p>
			{/if}
			<a
				href={site}
				target="_blank"
				rel="noopener noreferrer"
				class="mt-3 inline-block text-sm action hover:underline"
			>
				{hostOf(site)} ↗
			</a>
		</div>
		{#if posts}
			<!-- A long stretch of the account's other documents: the list waits to be asked on. -->
			<InfiniteList
				pager={posts}
				key={(post) => post.rkey}
				held={stalled}
				onmore={() => posts.more()}
				empty={stalled ? 'None among this account’s newest documents' : 'No posts'}
			>
				{#snippet item(post)}
					{@const own = blogVerdict(authorOf(lookup), session.moderation, post.labels, did)}
					{#if own.state === 'shown'}
						<PostRow
							{post}
							actor={handle}
							publication={false}
							inline={inline?.data}
							warning={own.covered && !covered ? own.warning : undefined}
							covered={covered || own.covered}
						/>
					{/if}
				{/snippet}
			</InfiniteList>
		{/if}
	{:else if loaded?.error}
		<div class="flex flex-col items-center gap-4 px-6 py-16 text-center">
			<p class="text-sm muted">{loaded.error}</p>
			<Button variant="secondary" onclick={() => loaded?.reload()}>Try again</Button>
		</div>
	{:else if bridged || loaded?.data === null}
		<p class="px-6 py-16 text-center text-sm muted">Publication not found</p>
	{:else}
		<Spinner class="pt-16" />
	{/if}
</div>
