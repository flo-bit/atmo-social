<script lang="ts">
	import * as TID from '@atcute/tid';
	import { Button, Checkbox, Icon, IconButton, Input, Select } from '@atmo-dev/kit';
	import { Trash2 } from '@sketchyicons/svelte';
	import { errorMessage } from '#lib/api.js';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import SignedOut from '#lib/components/SignedOut.svelte';
	import { setPref, type MutedWord, type RawPref } from '#lib/state/prefs.js';
	import { session } from '#lib/state/session.svelte.js';
	import { toast } from '#lib/state/toast.svelte.js';

	let value = $state('');
	let duration = $state('forever');
	let tagsOnly = $state(false);
	let excludeFollowing = $state(false);

	const items = (raw: RawPref[]): MutedWord[] =>
		raw.find((p) => p.$type === 'app.bsky.actor.defs#mutedWordsPref')?.items ?? [];
	async function change(fn: (items: MutedWord[]) => MutedWord[]) {
		try {
			await session.updatePrefs((raw) => setPref(raw, 'mutedWordsPref', { items: fn(items(raw)) }));
		} catch (e) {
			toast(errorMessage(e));
		}
	}

	const hours: Record<string, number> = { day: 24, week: 24 * 7, month: 24 * 30 };
	async function add(event: SubmitEvent) {
		event.preventDefault();
		// Tags are stored without the leading #.
		const word = value.trim().replace(/^#(?!️)/, '');
		if (!word) return;
		const entry: MutedWord = {
			id: TID.now(),
			value: word,
			targets: tagsOnly ? ['tag'] : ['content', 'tag'],
			actorTarget: excludeFollowing ? 'exclude-following' : 'all',
			expiresAt: hours[duration]
				? new Date(Date.now() + hours[duration] * 3_600_000).toISOString()
				: undefined
		};
		value = '';
		await change((list) => [...list.filter((w) => w.value !== word), entry]);
	}
	const remove = (word: MutedWord) =>
		change((list) => list.filter((w) => (word.id ? w.id !== word.id : w.value !== word.value)));
</script>

<svelte:head><title>Muted words · Atmo Social</title></svelte:head>

<PageHeader title="Muted words and tags" />

{#if session.signedIn}
	<form class="grid gap-3 border-b line px-4 py-4" onsubmit={add}>
		<div class="flex gap-2">
			<Input
				bind:value
				placeholder="Word, phrase or #tag"
				aria-label="Word to mute"
				maxlength={100}
			/>
			<Button type="submit" disabled={!value.trim()}>Mute</Button>
		</div>
		<div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
			<Select
				bind:value={duration}
				aria-label="Duration"
				wrapperClass="w-auto"
				class="min-h-9 py-1.5 pr-8 text-sm"
			>
				<option value="forever">Forever</option>
				<option value="day">24 hours</option>
				<option value="week">7 days</option>
				<option value="month">30 days</option>
			</Select>
			<label class="flex cursor-pointer items-center gap-2">
				<Checkbox bind:checked={tagsOnly} /> Tags only
			</label>
			<label class="flex cursor-pointer items-center gap-2">
				<Checkbox bind:checked={excludeFollowing} /> Not people you follow
			</label>
		</div>
	</form>

	{#each session.prefs.mutedWords as word (word.id ?? word.value)}
		<div class="flex items-center gap-3 border-b line py-2.5 pr-2 pl-4">
			<div class="min-w-0 flex-1">
				<p class="truncate text-[15px] font-medium">{word.value}</p>
				<p class="text-xs muted">
					{word.targets.includes('content') ? 'Text and tags' : 'Tags only'}
					{word.actorTarget === 'exclude-following' ? ' · not people you follow' : ''}
					{word.expiresAt ? ` · until ${new Date(word.expiresAt).toLocaleDateString('en')}` : ''}
				</p>
			</div>
			<IconButton label="Remove {word.value}" size="sm" onclick={() => remove(word)}>
				<Icon img={Trash2} size={17} />
			</IconButton>
		</div>
	{:else}
		<p class="px-6 py-14 text-center text-sm muted">No muted words</p>
	{/each}
{:else}
	<SignedOut text="Sign in to continue" />
{/if}
