import { cubicOut } from 'svelte/easing';
import { slide } from 'svelte/transition';

/** Open downwards and fade in; at once for readers who ask for less motion. */
export function reveal(node: Element) {
	const still =
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const opening = slide(node, { duration: still ? 0 : 200, easing: cubicOut });
	return {
		...opening,
		css: (t: number, u: number) => `${opening.css?.(t, u) ?? ''}opacity: ${t};`
	};
}
