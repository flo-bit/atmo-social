import { cubicOut } from 'svelte/easing';
import { slide } from 'svelte/transition';

/**
 * Add a fade to a transition's CSS. A later opacity wins over the one already there. Svelte
 * leaves the last declaration unterminated, so a separator comes first.
 */
export const withFade = (css: string, t: number) => `${css};opacity: ${t};`;

/** Open downwards and fade in; at once for readers who ask for less motion. */
export function reveal(node: Element) {
	const still =
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const opening = slide(node, { duration: still ? 0 : 200, easing: cubicOut });
	return { ...opening, css: (t: number, u: number) => withFade(opening.css?.(t, u) ?? '', t) };
}
