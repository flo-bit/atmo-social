<script lang="ts">
	import {
		Subheading,
		ToggleGroup,
		ToggleGroupItem,
		accentColors,
		baseColors
	} from '@atmo-dev/kit';
	import { MediaQuery } from 'svelte/reactivity';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import { saveSettings, setTheme, settings, theme, type Theme } from '#lib/state/ui.svelte.js';

	// The sidebar only exists on wide screens, and hiding it needs a pointer to bring it back.
	const sidebar = new MediaQuery('(width >= 40rem) and (hover: hover) and (pointer: fine)', false);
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
		<Subheading>Dark theme</Subheading>
		<ToggleGroup
			value={theme.darkTheme}
			class="mt-2.5"
			aria-label="Dark theme"
			onValueChange={(darkTheme) =>
				darkTheme && setTheme({ darkTheme: darkTheme as Theme['darkTheme'] })}
		>
			<ToggleGroupItem value="dim">Dim</ToggleGroupItem>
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

<div class="border-t line">
	<SettingToggle
		label="Hide post lines"
		description="No lines between posts or along the sides of the column."
		checked={settings.hidePostLines}
		onchange={(hidePostLines) => saveSettings({ hidePostLines })}
	/>
	{#if sidebar.current}
		<SettingToggle
			label="Hide sidebar"
			description="Show it only while the pointer is near the left edge."
			checked={settings.hideSidebar}
			onchange={(hideSidebar) => saveSettings({ hideSidebar })}
		/>
	{/if}
</div>
