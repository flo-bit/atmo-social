<script lang="ts">
	import { Button, Checkbox, Icon, IconButton, Popover } from '@atmo-dev/kit';
	import { SlidersHorizontal } from '@sketchyicons/svelte';
	import { ALL_ATMOSPHERE_KINDS, enabledAtmosphereKinds } from '#lib/atmosphere/foryou.js';
	import { saveKinds, selectedKinds } from '#lib/atmosphere/preferences.svelte.js';
	import type { AtmosphereKind } from '#lib/atmosphere/types.js';
	import { settings } from '#lib/state/ui.svelte.js';

	const labels: Record<string, string> = {
		blog: 'Blog posts',
		event: 'Events',
		grain: 'Photo galleries',
		livestream: 'Live streams',
		review: 'Movie and TV reviews',
		repo: 'Repositories',
		snippet: 'Code snippets'
	};
	let open = $state(false);
	let available = $derived(settings.atmosphereInForYou ? enabledAtmosphereKinds() : []);
	let selected = $derived(selectedKinds() ?? ALL_ATMOSPHERE_KINDS);
	let filtered = $derived(available.some((kind) => !selected.includes(kind)));
	let draft = $state.raw<readonly AtmosphereKind[]>([]);

	function apply() {
		open = false;
		if (available.every((kind) => selected.includes(kind) === draft.includes(kind))) return;
		// App switches temporarily hide kinds, without changing their saved selection.
		saveKinds(
			ALL_ATMOSPHERE_KINDS.filter((kind) =>
				(available.includes(kind) ? draft : selected).includes(kind)
			)
		);
		scrollTo({ top: 0 });
	}
</script>

<Popover
	bind:open={
		() => open,
		(next) => {
			if (next) draft = selected;
			open = next;
		}
	}
	align="end"
	aria-label="Filter For You"
	class="max-h-[var(--bits-popover-content-available-height)] w-64 overflow-y-auto p-3"
>
	{#snippet trigger({ props })}
		<IconButton
			{...props}
			label="Filter For You"
			class={filtered ? 'text-accent-700 dark:text-accent-300' : ''}
		>
			<Icon img={SlidersHorizontal} size={19} />
		</IconButton>
	{/snippet}
	{#if available.length}
		<div class="flex items-center pl-1 text-sm font-semibold">
			<span class="mr-auto">Atmosphere</span>
			<Button size="sm" variant="ghost" onclick={() => (draft = available)}>All</Button>
			<Button size="sm" variant="ghost" onclick={() => (draft = [])}>None</Button>
		</div>
		{#each available as kind (kind)}
			<label class="flex min-h-11 cursor-pointer items-center gap-3 px-1 text-sm">
				<Checkbox
					checked={draft.includes(kind)}
					onchange={(e) =>
						(draft = e.currentTarget.checked ? [...draft, kind] : draft.filter((k) => k !== kind))}
				/>
				{labels[kind] ?? kind}
			</label>
		{/each}
		<Button class="mt-2 w-full" onclick={apply}>Apply</Button>
	{:else}
		<p class="text-sm">
			Enable Atmosphere items in <a
				class="action"
				href="/settings/apps"
				onclick={() => (open = false)}
			>
				Settings → Apps
			</a>.
		</p>
	{/if}
</Popover>
