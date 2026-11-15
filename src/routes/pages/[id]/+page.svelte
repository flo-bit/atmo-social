<script lang="ts">
	import { page } from '$app/state';
	import SiteView from '#lib/sites/SiteView.svelte';
	import { localSites } from '#lib/state/local-sites.svelte.js';

	let site = $derived(localSites.items.find((entry) => entry.id === page.params.id));
</script>

<svelte:head><title>{site?.name ?? 'Page'} · Atmo Social</title></svelte:head>

{#if site}
	<!-- An edited page is drawn afresh, so its sections load what they now declare. -->
	<!-- On its own, the page starts below the way back. -->
	<div class={site.sidebar ? '' : 'max-sm:pt-12'}>
		{#key site.rev}<SiteView {site} />{/key}
	</div>
{:else}
	<p class="px-6 py-14 text-center text-sm muted">
		This page is not on this device. <a href="/pages" class="action hover:underline">All pages</a>
	</p>
{/if}
