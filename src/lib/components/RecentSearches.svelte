<script lang="ts">
	import { Button, Icon, IconButton, Subheading } from '@atmo-dev/kit';
	import { History, X } from '@sketchyicons/svelte';
	import { queryParts } from '#lib/search-query.js';
	import {
		clearRecentSearches,
		forgetPerson,
		forgetQuery,
		recentSearches,
		rememberPerson,
		rememberQuery
	} from '#lib/state/recent-searches.svelte.js';
	import { session } from '#lib/state/session.svelte.js';
	import { displayName } from '#lib/util/format.js';
	import { opened } from '#lib/util/opened.js';
	import { profileHref } from '#lib/util/uri.js';
	import UserAvatar from './UserAvatar.svelte';

	// Searches run and accounts opened from search on this device, each removable.
	let recent = $derived(recentSearches());
</script>

{#if recent.people.length || recent.queries.length}
	<section class="border-b line pt-4 pb-2">
		<div class="flex items-center justify-between gap-3 pr-2 pl-4">
			<Subheading>Recent</Subheading>
			<Button variant="ghost" size="sm" onclick={clearRecentSearches}>Clear</Button>
		</div>
		{#if recent.people.length}
			<ul class="mt-2 flex [scrollbar-width:none] gap-1 overflow-x-auto px-2.5 pb-1">
				{#each recent.people as person (person.did)}
					<li class="group relative shrink-0">
						<a
							href={profileHref(person)}
							class="flex w-[4.5rem] flex-col items-center gap-1.5 rounded-ui p-1.5 hover:recess"
							use:opened={() => rememberPerson(person)}
						>
							<UserAvatar profile={person} size={52} link={false} />
							<span class="w-full truncate text-center text-xs">{displayName(person)}</span>
						</a>
						<IconButton
							label="Remove {displayName(person)}"
							variant="secondary"
							class="absolute top-0 right-0 size-6 rounded-full opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
							onclick={() => forgetPerson(person.did)}
						>
							<Icon img={X} size={13} />
						</IconButton>
					</li>
				{/each}
			</ul>
		{/if}
		<ul>
			{#each recent.queries as query (query)}
				<li class="flex items-center pr-2 hover:recess">
					<a
						href="/search?q={encodeURIComponent(query)}"
						class="flex min-w-0 flex-1 items-center gap-3 py-2 pl-4 text-[15px]"
						use:opened={() => rememberQuery(query)}
					>
						<Icon img={History} size={17} class="shrink-0 muted" />
						<span class="min-w-0 truncate">
							{#each queryParts(query, session.did ?? undefined) as part, index (index)}<span
									class={part.filter ? 'action' : ''}
								>
									{part.text}
								</span>{/each}
						</span>
					</a>
					<IconButton label="Remove “{query}”" size="sm" onclick={() => forgetQuery(query)}>
						<Icon img={X} size={15} />
					</IconButton>
				</li>
			{/each}
		</ul>
	</section>
{/if}
