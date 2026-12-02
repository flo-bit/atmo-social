<script lang="ts">
	import { PublicationIcon } from '@atmo-dev/kit/articles';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import type { ProfileSectionProps } from '../types.js';
	import { loadAccount, loadInline, loadPublications, postList } from './api.js';
	import { imageUrl } from './images.js';
	import { hostOf } from './links.js';
	import PostRow from './PostRow.svelte';

	let { did, section }: ProfileSectionProps = $props();

	let posts = $derived(postList(did));
	// One answer for the whole list: whether this author has their posts read on their own site.
	let inline = $derived(
		query(`blog:inline:${did}`, async () => loadInline(await loadAccount(did)))
	);
	let publications = $derived(
		query(`blog:publications:${did}`, async () =>
			[...(await loadPublications(await loadAccount(did))).values()].map(
				(entry) => entry.publication
			)
		)
	);
</script>

{#if section === 'publications'}
	{#if publications.data}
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
					src={publication.icon ? imageUrl(did, publication.icon, 'icon') : undefined}
					size={40}
				/>
				<span class="min-w-0 flex-1">
					<span class="block truncate text-[15px] font-semibold group-hover/publication:action"
						>{publication.name}</span
					>
					{#if publication.description}
						<span class="line-clamp-2 block text-sm leading-snug muted"
							>{publication.description}</span
						>
					{/if}
					<span class="mt-0.5 block truncate text-[13px] muted">{hostOf(url)} ↗</span>
				</span>
			</a>
		{:else}
			<p class="px-6 py-14 text-center text-sm muted">No publications</p>
		{/each}
	{:else if publications.error}
		<p class="px-6 py-14 text-center text-sm muted">{publications.error}</p>
	{:else}
		<Spinner />
	{/if}
{:else}
	<InfiniteList pager={posts} key={(post) => post.rkey} empty="No posts">
		{#snippet item(post)}
			<PostRow
				{post}
				elsewhere={!!post.url &&
					!post.url.startsWith('https://atmo.blog/') &&
					inline.data === 'here'}
			/>
		{/snippet}
	</InfiniteList>
{/if}
