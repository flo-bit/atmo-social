<script lang="ts">
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import { blogSettings, setBlogOpen } from '#lib/apps/blog/settings.svelte.js';
	import { saveSettings, settings } from '#lib/state/ui.svelte.js';
</script>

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
<SettingToggle
	label="3D photos"
	description="A button on photos that adds depth to move around in. The first time, it downloads about 25 MB."
	checked={settings.parallax}
	onchange={(parallax) => saveSettings({ parallax })}
/>
<SettingToggle
	label="Read blog posts here"
	description="Otherwise they open on their own site."
	checked={blogSettings.open === 'here'}
	onchange={(here) => setBlogOpen(here ? 'here' : 'site')}
/>
