<script lang="ts">
	import { avatarThumb } from '#lib/util/avatar.js';
	import { page } from '$app/state';
	import { Icon, IconButton } from '@atmo-dev/kit';
	import { List, Plus, Rss, Search, User, Users, X } from '@sketchyicons/svelte';
	import { levels, MAX_WEIGHT, MIN_WEIGHT, newWeight, percents } from '#lib/blend.js';
	import Menu, { type MenuItem } from '#lib/components/Menu.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import {
		MAX_SOURCES,
		sameSource,
		sourceLabel,
		type LocalFeed,
		type LocalFeedSource
	} from '#lib/local-feeds.js';
	import {
		feedMeta,
		feedNames,
		loadFeedMeta,
		loadSourceMeta
	} from '#lib/state/feed-meta.svelte.js';
	import { localFeeds, saveLocalFeed } from '#lib/state/local-feeds.svelte.js';
	import { DISCOVER } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';

	let feed = $derived(localFeeds.items.find((entry) => entry.id === page.params.id));
	let sources = $derived(feed?.sources ?? []);
	$effect(() => loadSourceMeta(sources));
	$effect(() => loadFeedMeta(session.prefs.savedFeeds));
	let names = $derived(feedNames());

	const save = (patch: Partial<LocalFeed>) => feed && saveLocalFeed({ ...feed, ...patch });

	// While a slider is dragged the amounts are only shown; they are kept when it is let go.
	let dragged = $state<number[] | null>(null);
	let weights = $derived(dragged ?? levels(sources.map((source) => source.weight)));
	let amounts = $derived(percents(weights));
	const slide = (index: number, value: number) =>
		(dragged = weights.map((weight, other) => (other === index ? value : weight)));
	function commit() {
		if (dragged)
			save({ sources: sources.map((source, index) => ({ ...source, weight: dragged![index] })) });
		dragged = null;
	}

	const iconOf = (source: LocalFeedSource) =>
		source.type === 'following'
			? Users
			: source.type === 'list'
				? List
				: source.type === 'author'
					? User
					: source.type === 'search'
						? Search
						: Rss;

	/** Following and the account's saved feeds and lists that are not in the mix yet. */
	let addable = $derived.by((): MenuItem[] => {
		const saved = session.signedIn ? session.prefs.savedFeeds : [];
		const options: LocalFeedSource[] = saved.map((entry) =>
			entry.type === 'timeline' ? { type: 'following' } : { type: entry.type, uri: entry.value }
		);
		if (!saved.some((entry) => entry.value === DISCOVER))
			options.push({ type: 'feed', uri: DISCOVER });
		const used = new Set<string>();
		return options
			.filter((option) => !sources.some((source) => sameSource(source, option)))
			.flatMap((option) => {
				const uri = 'uri' in option ? option.uri : '';
				const name = uri === DISCOVER && !names[uri] ? 'Discover' : sourceLabel(option, names);
				// Feeds whose names are not known yet cannot be told apart.
				if (/^a (feed|list)$/.test(name)) return [];
				const label = used.has(name) && feedMeta[uri]?.by ? `${name} (@${feedMeta[uri].by})` : name;
				if (used.has(label)) return [];
				used.add(label);
				return [
					{
						label,
						icon: iconOf(option),
						image: feedMeta[uri]?.avatar,
						onselect: () =>
							save({
								sources: [
									...sources.map((entry, index) => ({ ...entry, weight: weights[index] })),
									{ ...option, weight: newWeight(weights) }
								]
							})
					}
				];
			});
	});
</script>

<PageHeader title="Edit feed" />

{#if feed}
	<input
		value={feed.name}
		aria-label="Name"
		placeholder="Name"
		maxlength={40}
		class="block w-full bg-transparent px-4 pt-6 pb-4 text-2xl font-semibold tracking-tight outline-none placeholder:muted"
		onchange={(event) => {
			const name = event.currentTarget.value.trim();
			if (name) save({ name });
			else event.currentTarget.value = feed.name;
		}}
	/>

	<ul class="border-t line">
		{#each sources as source, index (index)}
			{@const meta = 'uri' in source ? feedMeta[source.uri] : undefined}
			{@const label = sourceLabel(source, names).replace(/^a (feed|list)$/, '…')}
			<li class="flex items-center gap-3 border-b line py-2.5 pr-2 pl-4">
				{#if meta?.avatar}
					<img
						src={avatarThumb(meta.avatar)}
						alt=""
						class="size-9 shrink-0 rounded-lg object-cover"
					/>
				{:else}
					<span class="grid size-9 shrink-0 place-items-center rounded-lg recess muted">
						<Icon img={iconOf(source)} size={18} />
					</span>
				{/if}
				<div class="min-w-0 flex-1">
					<div class="flex items-baseline gap-3">
						<span class="min-w-0 flex-1 truncate text-[15px] font-medium">{label}</span>
						{#if sources.length > 1}
							<span class="text-sm muted tabular-nums" data-mix-share>{amounts[index]}%</span>
						{/if}
					</div>
					{#if sources.length > 1}
						<input
							type="range"
							class="mix-slider"
							min={MIN_WEIGHT}
							max={MAX_WEIGHT}
							step="0.1"
							value={weights[index]}
							style:--fill={(weights[index] - MIN_WEIGHT) / (MAX_WEIGHT - MIN_WEIGHT)}
							aria-label="How much from {label}"
							aria-valuetext="{amounts[index]}%"
							oninput={(event) => slide(index, event.currentTarget.valueAsNumber)}
							onchange={commit}
						/>
					{/if}
				</div>
				{#if sources.length > 1}
					<IconButton
						label="Remove"
						size="sm"
						class="muted"
						onclick={() =>
							save({
								sources: sources
									.map((entry, other) => ({ ...entry, weight: weights[other] }))
									.filter((_, other) => other !== index)
							})}
					>
						<Icon img={X} size={17} />
					</IconButton>
				{/if}
			</li>
		{/each}
		{#if sources.length < MAX_SOURCES && addable.length}
			<li class="border-b line">
				<Menu label="Add a feed" align="start" items={addable}>
					{#snippet trigger({ props })}
						<button
							{...props}
							type="button"
							class="flex w-full cursor-pointer items-center gap-3 py-2 pr-2 pl-4 text-left text-[15px] muted hover:recess focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-700 dark:focus-visible:outline-accent-300"
						>
							<span
								class="grid size-9 shrink-0 place-items-center rounded-lg border border-dashed line"
							>
								<Icon img={Plus} size={18} />
							</span>
							Add feed
						</button>
					{/snippet}
				</Menu>
			</li>
		{/if}
	</ul>

	<SettingToggle
		label="Show replies"
		checked={feed.replies !== false}
		onchange={(on) => save({ replies: on ? undefined : false })}
	/>
	<SettingToggle
		label="Show reposts"
		checked={feed.reposts !== false}
		onchange={(on) => save({ reposts: on ? undefined : false })}
	/>
	<SettingToggle
		label="First on Home"
		checked={!!feed.first}
		onchange={(on) => save({ first: on })}
	/>
{:else}
	<p class="px-6 py-14 text-center text-sm muted">This feed is not on this device.</p>
{/if}

<style>
	.mix-slider {
		--track: light-dark(var(--base-200), var(--base-800));
		--thumb: light-dark(var(--accent-600), var(--accent-400));
		/* Where the middle of the thumb is: it stops half its width short of either end. */
		--at: calc(0.625rem + var(--fill) * (100% - 1.25rem));
		display: block;
		width: 100%;
		height: 1.75rem;
		margin: 0;
		appearance: none;
		background: transparent;
		cursor: pointer;
		outline: none;
	}
	.mix-slider::-webkit-slider-runnable-track {
		height: 0.375rem;
		border-radius: 999px;
		background: linear-gradient(to right, var(--thumb) var(--at), var(--track) var(--at));
	}
	.mix-slider::-moz-range-track {
		height: 0.375rem;
		border-radius: 999px;
		background: var(--track);
	}
	.mix-slider::-moz-range-progress {
		height: 0.375rem;
		border-radius: 999px;
		background: var(--thumb);
	}
	.mix-slider::-webkit-slider-thumb {
		appearance: none;
		box-sizing: border-box;
		width: 1.25rem;
		height: 1.25rem;
		margin-top: -0.4375rem;
		border-radius: 999px;
		border: 2px solid light-dark(var(--base-50), var(--base-925));
		background: var(--thumb);
	}
	.mix-slider::-moz-range-thumb {
		box-sizing: border-box;
		width: 1.25rem;
		height: 1.25rem;
		border-radius: 999px;
		border: 2px solid light-dark(var(--base-50), var(--base-925));
		background: var(--thumb);
	}
	.mix-slider:focus-visible::-webkit-slider-thumb {
		outline: 2px solid var(--thumb);
		outline-offset: 2px;
	}
	.mix-slider:focus-visible::-moz-range-thumb {
		outline: 2px solid var(--thumb);
		outline-offset: 2px;
	}
</style>
