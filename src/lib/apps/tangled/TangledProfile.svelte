<script lang="ts">
	import { Button, hasModerationLabel } from '@atmo-dev/kit';
	import { TangledActivity, TangledRepoList } from '@atmo-dev/kit/tangled';
	import { getActivity } from '@atmo-dev/kit/tangled-data';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { authorOf, authorQuery, current } from '../blog/author.js';
	import { blogVerdict } from '../blog/moderation.js';
	import type { ProfileSectionProps } from '../types.js';
	import { repoList, snippetList, UNANSWERED } from './api.js';
	import { tangledOptions } from './links.js';
	import { mayName, withoutSourceName } from './moderation.js';
	import SnippetItem from './SnippetItem.svelte';

	let { did, section, profile }: ProfileSectionProps = $props();

	// The account as the profile page has already read it; looked up only without that. Nothing
	// is read from Tangled before its moderation is known, as for the Blog section.
	let given = $derived(profile?.did === did ? profile : undefined);
	let lookup = $derived(given ? undefined : query(...authorQuery(did)));
	let author = $derived(given ? current(given) : lookup ? authorOf(lookup) : undefined);
	let verdict = $derived(blogVerdict(author, session.moderation, [], did));
	// Kit shows nothing of an account with any moderation label, whatever the reader allows:
	// rather than every tab saying it is empty, one notice, and nothing is read.
	let labelled = $derived(!!author && hasModerationLabel(author));
	let handle = $derived(
		given?.handle && given.handle !== 'handle.invalid' ? given.handle : undefined
	);

	let open = $derived(verdict.state === 'shown' && !labelled);
	let repos = $derived(open && section === 'repos' ? repoList(did) : undefined);
	// A fork's source is named only when the reader may see that account.
	let shownRepos = $derived(
		repos?.items.map(({ repo, source }) =>
			source === undefined ||
			(source && mayName({ author: current(source), did: source.did }, session.moderation))
				? repo
				: withoutSourceName(repo)
		) ?? []
	);
	let snippets = $derived(open && section === 'snippets' ? snippetList(did, handle) : undefined);
	let activity = $derived(
		open && section === 'activity'
			? query(`tangled:activity:${did}`, () =>
					// Tangled takes a few seconds to count a busy account's months.
					getActivity(did, { months: 6 }, { timeout: 20_000 }).catch(() => {
						throw new Error(UNANSWERED);
					})
				)
			: undefined
	);
	let active = $derived(
		activity?.data?.months.some(
			(month) => month.commits || month.repos.length || month.issues.length || month.pulls.length
		)
	);
</script>

{#if verdict.state === 'hidden'}
	<p class="px-6 py-14 text-center text-sm muted" data-tangled-gate="hidden">{verdict.reason}</p>
{:else if verdict.state === 'unknown'}
	<!-- Without the account's moderation nothing is shown. -->
	<div class="flex flex-col items-center gap-3 px-6 py-14 text-center" data-tangled-gate="unknown">
		<p class="text-sm muted">Could not load this</p>
		<Button variant="secondary" size="sm" onclick={() => lookup?.reload()}>Try again</Button>
	</div>
{:else if verdict.state === 'pending'}
	<Spinner />
{:else if labelled}
	<p class="px-6 py-14 text-center text-sm muted" data-tangled-gate="labelled">
		Not shown for labelled accounts
	</p>
{:else if repos}
	{#if shownRepos.length}
		<TangledRepoList
			repos={shownRepos}
			write={tangledOptions.write}
			viewer={tangledOptions.viewer}
			class="p-3"
		/>
	{/if}
	<InfiniteList pager={repos} empty="No repositories" />
{:else if snippets}
	{#if snippets.items.length}
		<ul class="grid gap-5 p-3">
			{#each snippets.items as item (item.uri)}
				<SnippetItem {item} {did} />
			{/each}
		</ul>
	{/if}
	<InfiniteList pager={snippets} empty="No snippets" />
{:else if activity}
	{#if active && activity.data}
		<TangledActivity months={activity.data.months} class="px-4 py-4" />
	{:else if activity.data}
		<p class="px-6 py-14 text-center text-sm muted">No activity in the last six months</p>
	{:else if activity.error}
		<div class="flex flex-col items-center gap-3 px-6 py-10 text-center">
			<p class="text-sm muted">{activity.error}</p>
			<Button variant="secondary" size="sm" onclick={() => activity.reload()}>Try again</Button>
		</div>
	{:else}
		<Spinner />
	{/if}
{/if}
