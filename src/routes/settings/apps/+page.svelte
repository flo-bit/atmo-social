<script lang="ts">
	import { optionalApps } from '#lib/apps/index.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import { saveSettings, settings } from '#lib/state/ui.svelte.js';
</script>

<svelte:head><title>Apps · Atmo Social</title></svelte:head>

<PageHeader title="Apps" />

{#each optionalApps as app (app.id)}
	<SettingToggle
		label={app.label}
		description={app.description}
		checked={settings.apps.includes(app.id)}
		onchange={(on) =>
			saveSettings({
				apps: on ? [...settings.apps, app.id] : settings.apps.filter((id) => id !== app.id)
			})}
	/>
{/each}
