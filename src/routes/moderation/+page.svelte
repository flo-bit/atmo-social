<script lang="ts">
	import { Select, Subheading } from '@atmo-dev/kit';
	import { Ban, Funnel, List, VolumeX } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SettingLink from '#lib/components/SettingLink.svelte';
	import SettingToggle from '#lib/components/SettingToggle.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { setPref, type LabelVisibility } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';

	// Configurable built-in labels; the adult ones only apply once adult content is enabled.
	const labels = [
		{
			id: 'porn',
			name: 'Adult content',
			description: 'Explicit sexual images',
			adult: true,
			fallback: 'hide'
		},
		{
			id: 'sexual',
			name: 'Sexually suggestive',
			description: 'Not explicit',
			adult: true,
			fallback: 'warn'
		},
		{
			id: 'graphic-media',
			name: 'Graphic media',
			description: 'Violence and gore',
			adult: true,
			fallback: 'warn'
		},
		{
			id: 'nudity',
			name: 'Non-sexual nudity',
			description: 'Artistic or everyday nudity',
			adult: false,
			fallback: 'ignore'
		}
	] as const;

	const visibility = (id: string, fallback: string) => {
		const value = session.prefs.labels.find((l) => l.label === id && !l.labelerDid)?.visibility;
		return value === 'show' ? 'ignore' : (value ?? fallback);
	};

	async function change(fn: Parameters<typeof session.updatePrefs>[0]) {
		try {
			await session.updatePrefs(fn);
		} catch (e) {
			toast(errorMessage(e));
		}
	}
	const setAdult = (enabled: boolean) =>
		change((raw) => setPref(raw, 'adultContentPref', { enabled }));
	const setLabel = (label: string, value: LabelVisibility) =>
		change((raw) =>
			setPref(
				raw,
				'contentLabelPref',
				{ label, visibility: value },
				(p) => p.label === label && !p.labelerDid
			)
		);
</script>

<svelte:head><title>Moderation · Atmo Social</title></svelte:head>

<PageHeader title="Moderation" />

{#if session.signedIn}
	<SettingLink href="/moderation/muted-words" label="Muted words and tags" icon={Funnel} />
	<SettingLink href="/moderation/modlists" label="Moderation lists" icon={List} />
	<SettingLink href="/moderation/muted-accounts" label="Muted accounts" icon={VolumeX} />
	<SettingLink href="/moderation/blocked-accounts" label="Blocked accounts" icon={Ban} />

	<Subheading class="px-4 pt-6 pb-2">Content filters</Subheading>
	<SettingToggle
		label="Enable adult content"
		checked={session.prefs.adultContentEnabled}
		onchange={setAdult}
	/>
	{#each labels as label (label.id)}
		{@const locked = label.adult && !session.prefs.adultContentEnabled}
		<div class="flex items-center gap-4 border-b line px-4 py-3">
			<div class="min-w-0 flex-1">
				<p class="text-[15px]">{label.name}</p>
				<p class="text-sm muted">{label.description}</p>
			</div>
			<Select
				value={locked ? 'hide' : visibility(label.id, label.fallback)}
				disabled={locked}
				aria-label={label.name}
				wrapperClass="w-auto"
				class="min-h-9 py-1.5 pr-8 text-sm"
				onchange={(e) => setLabel(label.id, e.currentTarget.value as LabelVisibility)}
			>
				<option value="ignore">Show</option>
				<option value="warn">Warn</option>
				<option value="hide">Hide</option>
			</Select>
		</div>
	{/each}
{:else}
	<SignedOut text="Sign in to change moderation settings" />
{/if}
