<script lang="ts">
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import { saveSettings, settings } from '#lib/state/ui.svelte.js';
</script>

<svelte:head><title>Content and media · Atmo Social</title></svelte:head>

<PageHeader title="Content and media" />

<SettingToggle
	label="Autoplay videos"
	description="Videos play muted when they scroll into view."
	checked={settings.autoplay}
	onchange={(autoplay) => saveSettings({ autoplay })}
/>
<SettingToggle
	label="Require image descriptions"
	description="Posting is blocked until every image has a description."
	checked={settings.requireAlt}
	onchange={(requireAlt) => saveSettings({ requireAlt })}
/>
<SettingToggle
	label="Show labels"
	description="Labels that moderation services add to posts and accounts."
	checked={settings.showLabels}
	onchange={(showLabels) => saveSettings({ showLabels })}
/>
<SettingToggle
	label="Nest replies"
	description="Replies sit under the post they answer. Each thread can be switched on its own."
	checked={settings.threadView === 'tree'}
	onchange={(nested) => saveSettings({ threadView: nested ? 'tree' : 'linear' })}
/>
