<script lang="ts" module>
	import type { IconNode } from '@sketchyicons/svelte';
	export type MenuItem = {
		/** Stable identity when labels can repeat or change. */
		key?: string;
		label: string;
		icon?: IconNode;
		/** Small picture shown instead of the icon, e.g. a feed's avatar. */
		image?: string;
		/** Marks the current choice in a list of options. */
		checked?: boolean;
		onselect?: () => void;
		href?: string;
		destructive?: boolean;
		/** Starts a new visual group. */
		separated?: boolean;
	};
</script>

<script lang="ts">
	import { avatarThumb } from '#lib/util/avatar.js';
	import type { Snippet } from 'svelte';
	import { DropdownMenu } from 'bits-ui';
	import { Button, Icon } from '@atmo-dev/kit';
	import { Check } from '@sketchyicons/svelte';

	let {
		items,
		label,
		trigger,
		align = 'end',
		open = $bindable(false)
	}: {
		items: readonly (MenuItem | false | null | undefined)[];
		label: string;
		trigger: Snippet<[{ props: Record<string, unknown> }]>;
		align?: 'start' | 'center' | 'end';
		open?: boolean;
	} = $props();
	let visible = $derived(items.filter((item): item is MenuItem => !!item));
</script>

<DropdownMenu.Root bind:open>
	<DropdownMenu.Trigger>
		{#snippet child({ props })}{@render trigger({ props })}{/snippet}
	</DropdownMenu.Trigger>
	<DropdownMenu.Portal>
		<DropdownMenu.Content
			{align}
			sideOffset={6}
			collisionPadding={12}
			loop
			aria-label={label}
			class="z-60 max-h-[min(28rem,calc(100dvh-2rem))] w-60 max-w-[calc(100vw-1.5rem)] origin-(--bits-dropdown-menu-content-transform-origin) overflow-y-auto rounded-panel border line page p-1.5 font-sans text-base-950 outline-none motion-safe:animate-[menu-in_90ms_ease-out] dark:text-base-50"
		>
			{#each visible as item (item.key ?? item.label)}
				{#if item.separated}<DropdownMenu.Separator class="mx-2 my-1.5 border-t line" />{/if}
				<DropdownMenu.Item onSelect={item.onselect} textValue={item.label}>
					{#snippet child({ props })}
						<Button
							{...props}
							href={item.href}
							variant="ghost"
							class="min-h-10 w-full justify-start gap-3 px-3 py-2 text-sm text-base-950 outline-none data-highlighted:recess dark:text-base-50 {item.destructive
								? 'red text-accent-700 dark:text-accent-300'
								: ''}"
						>
							{#if item.image}
								<img
									src={avatarThumb(item.image)}
									alt=""
									class="size-6 shrink-0 rounded-md object-cover"
								/>
							{:else if item.icon}
								<span
									class="grid size-6 shrink-0 place-items-center {item.destructive ? '' : 'muted'}"
								>
									<Icon img={item.icon} size={18} />
								</span>
							{/if}
							<span class="min-w-0 flex-1 text-left leading-snug">{item.label}</span>
							{#if item.checked}<Icon img={Check} size={17} class="shrink-0 action" />{/if}
						</Button>
					{/snippet}
				</DropdownMenu.Item>
			{/each}
		</DropdownMenu.Content>
	</DropdownMenu.Portal>
</DropdownMenu.Root>
