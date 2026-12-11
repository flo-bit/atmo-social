<script lang="ts">
	import { switchApp } from '#lib/apps/enabled.js';
	import { appEnabled, optionalApps } from '#lib/apps/index.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import { saveSettings, settings } from '#lib/state/ui.svelte.js';
</script>

<PageHeader title="Apps" />

<SettingToggle
	label="Show in For You"
	description="Include blog posts, events, photo galleries, live streams, reviews and repositories in For You."
	checked={settings.atmosphereInForYou}
	onchange={(atmosphereInForYou) => saveSettings({ atmosphereInForYou })}
/>

{#each optionalApps as app (app.id)}
	<SettingToggle
		label={app.label}
		description={app.description}
		checked={appEnabled(app)}
		onchange={(on) => saveSettings({ appsOff: switchApp(settings.appsOff, app.id, on) })}
	/>
{/each}
