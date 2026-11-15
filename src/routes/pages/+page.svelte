<script lang="ts">
	import { Icon, IconButton } from '@atmo-dev/kit';
	import { LayoutTemplate, Trash2 } from '@sketchyicons/svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { customPages } from '#lib/pages/custom.js';
	import { describeSite } from '#lib/sites/types.js';
	import { localSites, removeLocalSite, siteHref } from '#lib/state/local-sites.svelte.js';
</script>

<svelte:head><title>Pages · Atmo Social</title></svelte:head>

<PageHeader title="Pages" />
{#if localSites.items.length || customPages.length}
	<ul>
		{#each customPages as custom (custom.slug)}
			<li class="flex items-center gap-2 border-b line py-2 pr-2 pl-4">
				<a href={custom.href} class="flex min-w-0 flex-1 items-center gap-3">
					<span class="grid size-9 shrink-0 place-items-center rounded-lg recess muted">
						<Icon img={LayoutTemplate} size={18} />
					</span>
					<span class="min-w-0">
						<span class="block truncate text-[15px] font-medium">{custom.title}</span>
						{#if custom.description}
							<span class="block truncate text-xs muted">{custom.description}</span>
						{/if}
					</span>
				</a>
			</li>
		{/each}
		{#each localSites.items as site (site.id)}
			<li class="flex items-center gap-2 border-b line py-2 pr-2 pl-4">
				<a href={siteHref(site.id)} class="flex min-w-0 flex-1 items-center gap-3">
					<span class="grid size-9 shrink-0 place-items-center rounded-lg recess muted">
						<Icon img={LayoutTemplate} size={18} />
					</span>
					<span class="min-w-0">
						<span class="block truncate text-[15px] font-medium">{site.name}</span>
						<span class="block truncate text-xs muted">{describeSite(site)}</span>
					</span>
				</a>
				<IconButton label="Remove" size="sm" onclick={() => removeLocalSite(site.id)}>
					<Icon img={Trash2} size={17} />
				</IconButton>
			</li>
		{/each}
	</ul>
{:else}
	<p class="px-6 py-14 text-center text-sm muted">No pages yet.</p>
{/if}
