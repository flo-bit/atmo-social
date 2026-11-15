<!-- Draws a page made on this device from its sections. -->
<script lang="ts">
	import Live from './Live.svelte';
	import Events from './blocks/Events.svelte';
	import Hero from './blocks/Hero.svelte';
	import Links from './blocks/Links.svelte';
	import People from './blocks/People.svelte';
	import Posts from './blocks/Posts.svelte';
	import ProfileBlock from './blocks/ProfileBlock.svelte';
	import Records from './blocks/Records.svelte';
	import TextBlock from './blocks/TextBlock.svelte';
	import { loadEvents, loadPeople, loadPosts, loadProfile, loadRecords } from './sources.js';
	import type { Site } from './types.js';

	let { site }: { site: Site } = $props();
</script>

<!-- The page's own colours apply inside it only. -->
<div class="{site.theme?.accent ?? ''} {site.theme?.base ?? ''} px-4 pb-16" data-site={site.id}>
	{#each site.sections as section, index (section.id)}
		<section class="py-5" data-site-section={index} aria-label={section.title ?? section.type}>
			{#if section.title}<h2 class="mb-3 text-xl font-semibold">{section.title}</h2>{/if}
			{#if section.type === 'hero'}
				<Hero {...section} />
			{:else if section.type === 'text'}
				<TextBlock markdown={section.markdown} />
			{:else if section.type === 'links'}
				<Links items={section.items} />
			{:else if section.type === 'profile'}
				<Live load={async () => [await loadProfile(section.actor)]}>
					{#snippet children(found)}<ProfileBlock profile={found[0]} />{/snippet}
				</Live>
			{:else if section.type === 'posts'}
				<Live load={() => loadPosts(section.source, section.limit)} empty="No posts found">
					{#snippet children(items)}<Posts {items} view={section.view} />{/snippet}
				</Live>
			{:else if section.type === 'events'}
				<Live load={() => loadEvents(section.source, section.limit)} empty="No events found">
					{#snippet children(events)}<Events {events} view={section.view} />{/snippet}
				</Live>
			{:else if section.type === 'people'}
				<Live load={() => loadPeople(section.actors)} empty="Nobody found">
					{#snippet children(profiles)}<People {profiles} />{/snippet}
				</Live>
			{:else if section.type === 'records'}
				<Live load={() => loadRecords(section.source, section.limit)} empty="No records found">
					{#snippet children(records)}<Records {records} fields={section.fields} />{/snippet}
				</Live>
			{/if}
		</section>
	{/each}
</div>
