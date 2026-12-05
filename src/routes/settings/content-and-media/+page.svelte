<script lang="ts">
	import { ToggleGroup, ToggleGroupItem } from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import type { ParallaxMode } from '#lib/parallax/pick.js';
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
<div class="flex flex-wrap items-center gap-x-4 gap-y-2.5 border-b line px-4 py-3">
	<span class="min-w-0 flex-1 basis-56">
		<span class="block text-[15px]" id="parallax-label">3D photos</span>
		<span class="mt-0.5 block text-sm leading-snug muted">
			Depth to move around in, with a button on each photo or as photos come into view. The first
			one downloads about 25 MB.
		</span>
	</span>
	<ToggleGroup
		bind:value={
			() => settings.parallax,
			// Pressing the chosen option again would leave none chosen; it stays as it is.
			(mode) => mode && saveSettings({ parallax: mode as ParallaxMode })
		}
		aria-labelledby="parallax-label"
	>
		<ToggleGroupItem value="off">Off</ToggleGroupItem>
		<ToggleGroupItem value="button">Button</ToggleGroupItem>
		<ToggleGroupItem value="auto">Automatic</ToggleGroupItem>
	</ToggleGroup>
</div>
<SettingToggle
	label="Read blog posts here"
	description="Otherwise they open on their own site."
	checked={blogSettings.open === 'here'}
	onchange={(here) => setBlogOpen(here ? 'here' : 'site')}
/>
