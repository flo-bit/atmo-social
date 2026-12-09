<script lang="ts">
	import { Icon, Popover } from '@atmo-dev/kit';
	import { Plus, SmilePlus } from '@sketchyicons/svelte';
	import { QUICK_REACTIONS } from '#lib/chat/reactions.svelte.js';
	import EmojiPanel from './EmojiPanel.svelte';

	// A row of common emoji, with the full picker behind the last button.
	let {
		open = $bindable(false),
		chosen,
		full,
		align = 'start',
		onpick
	}: {
		open?: boolean;
		/** Emoji the viewer already used on this message. */
		chosen: string[];
		/** No further emoji can be added; the ones used can still be taken back. */
		full: boolean;
		align?: 'start' | 'end';
		onpick: (emoji: string) => void;
	} = $props();

	let more = $state(false);
	$effect(() => {
		if (!open) more = false;
	});
	function pick(emoji: string) {
		open = false;
		onpick(emoji);
	}
	// Arrow keys move along the row, as in a toolbar.
	function keydown(event: KeyboardEvent) {
		if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
		const buttons = [
			...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button:enabled')
		];
		const index = buttons.indexOf(document.activeElement as HTMLElement);
		if (index < 0) return;
		event.preventDefault();
		const step = event.key === 'ArrowRight' ? 1 : -1;
		buttons[(index + step + buttons.length) % buttons.length].focus();
	}
</script>

<Popover bind:open {align} side="top" sideOffset={6} class="overflow-hidden p-1" aria-label="React">
	{#snippet trigger({ props })}
		<button
			{...props}
			type="button"
			aria-label="React"
			class="cursor-pointer rounded-full p-1.5 muted opacity-0 group-hover:opacity-100 hover:text-base-950 focus-visible:opacity-100 data-[state=open]:opacity-100 dark:hover:text-base-50 pointer-coarse:pointer-events-none pointer-coarse:w-0 pointer-coarse:overflow-hidden pointer-coarse:p-0"
		>
			<Icon img={SmilePlus} size={16} />
		</button>
	{/snippet}
	{#if more}
		<EmojiPanel onselect={pick} />
	{:else}
		<!-- svelte-ignore a11y_interactive_supports_focus -->
		<div
			role="toolbar"
			aria-label="Reactions"
			class="flex items-center gap-0.5"
			onkeydown={keydown}
		>
			{#each QUICK_REACTIONS as emoji (emoji)}
				{@const on = chosen.includes(emoji)}
				<button
					type="button"
					aria-label={on ? `Remove ${emoji}` : `React ${emoji}`}
					aria-pressed={on}
					disabled={full && !on}
					class="grid size-10 cursor-pointer place-items-center rounded-full text-xl transition-transform hover:recess disabled:cursor-default disabled:opacity-30 motion-safe:hover:scale-110 {on
						? 'recess'
						: ''}"
					onclick={() => pick(emoji)}
				>
					{emoji}
				</button>
			{/each}
			<button
				type="button"
				aria-label="More emoji"
				disabled={full}
				class="grid size-10 cursor-pointer place-items-center rounded-full muted hover:recess disabled:cursor-default disabled:opacity-30"
				onclick={() => (more = true)}
			>
				<Icon img={Plus} size={18} />
			</button>
		</div>
		{#if full}<p class="px-2 pt-1 pb-1.5 text-xs muted">Up to 5 reactions per message</p>{/if}
	{/if}
</Popover>
