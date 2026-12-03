<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { PublicationIcon } from '@atmo-dev/kit/articles';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import type { ProfileSectionProps } from '../types.js';
	import { loadAccount, loadInline, loadPublications, postList } from './api.js';
	import { authorOf, authorQuery, current } from './author.js';
	import { imageUrl } from './images.js';
	import { hostOf } from './links.js';
	import { blogVerdict } from './moderation.js';
	import PostRow from './PostRow.svelte';

	let { did, section, profile }: ProfileSectionProps = $props();

	// The account as the profile page has already read it; looked up only without that.
	let given = $derived(profile?.did === did ? profile : undefined);
	let lookup = $derived(given ? undefined : query(...authorQuery(did)));
	let author = $derived(given ? current(given) : lookup ? authorOf(lookup) : undefined);
	let verdict = $derived(blogVerdict(author, session.moderation, [], did));
	// On their own profile nothing is behind a click, but covered pictures stay out.
	let covered = $derived(verdict.state === 'shown' && (verdict.covered || verdict.muted));

	// Nothing is read from the account's server before its moderation is known.
	let posts = $derived(verdict.state === 'shown' ? postList(did) : undefined);
	// One answer for the whole list: whether this author has their posts read on their own site.
	let inline = $derived(
		verdict.state === 'shown'
			? query(`blog:inline:${did}`, async () => loadInline(await loadAccount(did)))
			: undefined
	);
	let publications = $derived(
		verdict.state === 'shown' && section === 'publications'
			? query(`blog:publications:${did}`, async () =>
					[...(await loadPublications(await loadAccount(did))).values()].map(
						(entry) => entry.publication
					)
				)
			: undefined
	);
</script>

{#if verdict.state === 'hidden'}
	<p class="px-6 py-14 text-center text-sm muted" data-blog-gate="hidden">{verdict.reason}</p>
{:else if verdict.state === 'unknown'}
	<!-- Without the account's moderation nothing is shown. -->
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center" data-blog-gate="unknown">
		<p class="text-sm muted">Could not load this</p>
		<Button variant="secondary" size="sm" onclick={() => lookup?.reload()}>Try again</Button>
	</div>
{:else if verdict.state === 'pending'}
	<Spinner />
{:else if section === 'publications'}
	{#if publications?.data}
		{#each publications.data as publication (publication.rkey)}
			{@const url =
				publication.url ?? `https://atmo.blog/profile/${did}/publication/${publication.rkey}`}
			<a
				href={url}
				target="_blank"
				rel="noopener noreferrer"
				class="group/publication flex items-center gap-3 border-b line px-4 py-3.5"
			>
				<PublicationIcon
					name={publication.name}
					src={publication.icon && !covered ? imageUrl(did, publication.icon, 'icon') : undefined}
					size={40}
				/>
				<span class="min-w-0 flex-1">
					<span class="block truncate text-[15px] font-semibold group-hover/publication:action"
						>{publication.name}</span
					>
					{#if publication.description}
						<span class="line-clamp-2 text-sm leading-snug muted">{publication.description}</span>
					{/if}
					<span class="mt-0.5 block truncate text-[13px] muted">{hostOf(url)} ↗</span>
				</span>
			</a>
		{:else}
			<p class="px-6 py-14 text-center text-sm muted">No publications</p>
		{/each}
	{:else if publications?.error}
		<p class="px-6 py-14 text-center text-sm muted">{publications.error}</p>
	{:else}
		<Spinner />
	{/if}
{:else if posts}
	<InfiniteList pager={posts} key={(post) => post.rkey} empty="No posts">
		{#snippet item(post)}
			{@const own = blogVerdict(author, session.moderation, post.labels, did)}
			{#if own.state === 'shown'}
				<PostRow
					{post}
					inline={inline?.data}
					warning={own.covered && !covered ? own.warning : undefined}
					covered={covered || own.covered}
				/>
			{/if}
		{/snippet}
	</InfiniteList>
{/if}
