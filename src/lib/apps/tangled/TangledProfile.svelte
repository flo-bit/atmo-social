<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { TangledActivity, TangledRepoList } from '@atmo-dev/kit/tangled';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { authorOf, current } from '../blog/author.js';
	import type { ProfileSectionProps } from '../types.js';
	import { activityOf, repoList, snippetList, visibleMonths } from './api.js';
	import { tangledOptions } from './links.js';
	import { mayName, tangledVerdict, withoutSourceName } from './moderation.js';
	import { tangledAuthor } from './reader.js';
	import SnippetItem from './SnippetItem.svelte';

	let { did, section, profile }: ProfileSectionProps = $props();

	let given = $derived(profile?.did === did ? profile : undefined);
	let lookup = $derived(
		session.prefsKnown && (!given || session.did) ? query(...tangledAuthor(did)) : undefined
	);
	let author = $derived(
		!session.prefsKnown
			? session.prefsReady
				? false
				: undefined
			: lookup
				? authorOf(lookup)
				: given && current(given)
	);
	let verdict = $derived(tangledVerdict({ author, did }, session.moderation));
	let handle = $derived(
		given?.handle && given.handle !== 'handle.invalid' ? given.handle : undefined
	);

	let open = $derived(verdict.state === 'shown' && !verdict.warning);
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
			? query(`tangled:activity:${did}`, () => activityOf(did))
			: undefined
	);
	let months = $derived(activity?.data && visibleMonths(activity.data, session.moderation));
	let active = $derived(
		months?.some(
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
		<Button
			variant="secondary"
			size="sm"
			onclick={() =>
				!session.prefsKnown
					? session.loadPrefs().catch(() => {})
					: Promise.all([session.loadLabelers(), lookup?.reload()])}
		>
			Try again
		</Button>
	</div>
{:else if verdict.state === 'pending'}
	<Spinner />
{:else if verdict.warning}
	<p class="px-6 py-14 text-center text-sm muted" data-tangled-gate="warning">
		{verdict.warning}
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
	{#if active && months}
		<TangledActivity {months} class="px-4 py-4" />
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
