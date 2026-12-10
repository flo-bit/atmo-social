<script lang="ts">
	import { Button } from '@atmo-dev/kit';
	import { TangledActivity, TangledRepoList } from '@atmo-dev/kit/tangled';
	import { getActivity } from '@atmo-dev/kit/tangled-data';
	import InfiniteList from '#lib/components/InfiniteList.svelte';
	import Spinner from '#lib/components/Spinner.svelte';
	import { query } from '#lib/state/query.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { authorOf, authorQuery, current } from '../blog/author.js';
	import { blogVerdict } from '../blog/moderation.js';
	import type { ProfileSectionProps } from '../types.js';
	import { repoList, stringList } from './api.js';
	import { tangledOptions } from './links.js';
	import StringItem from './StringItem.svelte';

	let { did, section, profile }: ProfileSectionProps = $props();

	// The account as the profile page has already read it; looked up only without that. Nothing
	// is read from Tangled before its moderation is known, as for the Blog section.
	let given = $derived(profile?.did === did ? profile : undefined);
	let lookup = $derived(given ? undefined : query(...authorQuery(did)));
	let author = $derived(given ? current(given) : lookup ? authorOf(lookup) : undefined);
	let verdict = $derived(blogVerdict(author, session.moderation, [], did));
	let handle = $derived(
		given?.handle && given.handle !== 'handle.invalid' ? given.handle : undefined
	);

	let open = $derived(verdict.state === 'shown');
	let repos = $derived(open && section === 'repos' ? repoList(did) : undefined);
	let strings = $derived(open && section === 'strings' ? stringList(did, handle) : undefined);
	let activity = $derived(
		open && section === 'activity'
			? query(`tangled:activity:${did}`, () =>
					// Tangled takes a few seconds to count a busy account's months.
					getActivity(did, { months: 6 }, { timeout: 20_000 })
				)
			: undefined
	);
	let months = $derived(
		activity?.data?.months.filter(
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
{:else if repos}
	{#if repos.items.length}
		<TangledRepoList
			repos={repos.items}
			write={tangledOptions.write}
			viewer={tangledOptions.viewer}
			class="p-3"
		/>
	{/if}
	<InfiniteList pager={repos} empty="No repositories" />
{:else if strings}
	{#if strings.items.length}
		<ul class="grid gap-5 p-3">
			{#each strings.items as item (item.uri)}
				<StringItem {item} {did} />
			{/each}
		</ul>
	{/if}
	<InfiniteList pager={strings} empty="No strings" />
{:else if activity}
	{#if months?.length}
		<TangledActivity {months} class="px-4 py-4" />
	{:else if months}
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
