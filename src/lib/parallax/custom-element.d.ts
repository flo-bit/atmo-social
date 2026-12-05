import type { HTMLAttributes } from 'svelte/elements';

declare module 'svelte/elements' {
	export interface SvelteHTMLElements {
		'img-auto-parallax': HTMLAttributes<HTMLElement> & {
			src?: string;
			alt?: string;
			trigger?: string;
			strength?: number;
			smoothing?: number;
			'cache-depth-map'?: string;
			'onparallax-ready'?: (event: Event) => void;
			'onparallax-error'?: (event: Event) => void;
		};
	}
}
