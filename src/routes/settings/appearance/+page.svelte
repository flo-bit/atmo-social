<script lang="ts">
	import {
		Subheading,
		ToggleGroup,
		ToggleGroupItem,
		accentColors,
		baseColors
	} from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { setTheme, theme, type Theme } from '#lib/state/ui.svelte.js';
</script>

<svelte:head><title>Appearance · Atmo Social</title></svelte:head>

<PageHeader title="Appearance" />

<div class="grid gap-7 px-4 py-5">
	<section>
		<Subheading>Mode</Subheading>
		<ToggleGroup
			value={theme.mode}
			class="mt-2.5"
			aria-label="Color mode"
			onValueChange={(mode) => mode && setTheme({ mode: mode as Theme['mode'] })}
		>
			<ToggleGroupItem value="system">System</ToggleGroupItem>
			<ToggleGroupItem value="light">Light</ToggleGroupItem>
			<ToggleGroupItem value="dark">Dark</ToggleGroupItem>
		</ToggleGroup>
	</section>

	<section>
		<Subheading>Accent</Subheading>
		<div class="mt-2.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Accent color">
			{#each accentColors as color (color)}
				<button
					type="button"
					role="radio"
					aria-checked={theme.accent === color}
					aria-label={color}
					title={color}
					class="{color} size-9 cursor-pointer rounded-full bg-accent-500 ring-offset-2 ring-offset-base-50 aria-checked:ring-2 aria-checked:ring-base-950 dark:ring-offset-base-925 dark:aria-checked:ring-base-50"
					onclick={() => setTheme({ accent: color })}
				></button>
			{/each}
		</div>
	</section>

	<section>
		<Subheading>Neutral</Subheading>
		<ToggleGroup
			value={theme.base}
			class="mt-2.5"
			aria-label="Neutral color"
			onValueChange={(base) => base && setTheme({ base })}
		>
			{#each baseColors as color (color)}
				<ToggleGroupItem value={color} class="capitalize">{color}</ToggleGroupItem>
			{/each}
		</ToggleGroup>
	</section>
</div>
