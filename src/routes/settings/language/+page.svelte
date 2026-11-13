<script lang="ts">
	import { Checkbox, Subheading } from '@atmo-dev/kit';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import { browserLanguage, languageName, LANGUAGES } from '#lib/util/languages.js';
	import { saveSettings, settings } from '#lib/state/ui.svelte.js';

	const codes = LANGUAGES;
	const names = { of: languageName };
	const browser = browserLanguage();

	function toggle(code: string, on: boolean) {
		const next = on ? [...settings.languages, code] : settings.languages.filter((c) => c !== code);
		saveSettings({ languages: next.slice(0, 3) });
	}
</script>

<svelte:head><title>Languages · Atmo Social</title></svelte:head>

<PageHeader title="Languages" />

<div class="px-4 py-5">
	<Subheading>Post languages</Subheading>
	<p class="mt-1 text-sm muted">
		Up to three languages attached to your posts. Defaults to {names.of(browser)}.
	</p>
	<ul class="mt-4 grid grid-cols-2 gap-x-4 sm:grid-cols-3">
		{#each codes as code (code)}
			{@const checked = settings.languages.includes(code)}
			<li>
				<label class="flex cursor-pointer items-center gap-2.5 py-1.5 text-[15px]">
					<Checkbox
						{checked}
						disabled={!checked && settings.languages.length >= 3}
						onchange={(e) => toggle(code, e.currentTarget.checked)}
					/>
					{names.of(code)}
				</label>
			</li>
		{/each}
	</ul>
</div>
