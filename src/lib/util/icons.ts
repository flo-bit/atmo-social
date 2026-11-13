import type { IconNode } from '@sketchyicons/svelte';

/** Solid variant of an outline icon: the same hand-drawn path, filled with the current color. */
export const filled = (icon: IconNode): IconNode =>
	icon.map(([tag, attributes]) => [tag, { ...attributes, fill: 'currentColor' }]) as IconNode;
