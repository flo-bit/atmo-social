// Which photos are in 3D in Automatic (`state.svelte.ts`), kept free of the page so it can be
// tested on its own.

export type Candidate = {
	key: string;
	/** From the middle of the photo to the middle of the window, in px. */
	distance: number;
	/** The photo viewer's photo, which comes before anything in posts. */
	first?: boolean;
};

/** At most `most` photos, the viewer's first, then those nearest the middle of the window. */
export function pick(candidates: Candidate[], off: ReadonlySet<string>, most: number) {
	const chosen = new Set<string>();
	const order = candidates
		.filter((candidate) => !off.has(candidate.key))
		.sort((a, b) => Number(!!b.first) - Number(!!a.first) || a.distance - b.distance);
	for (const { key } of order) {
		if (chosen.size >= most) break;
		chosen.add(key);
	}
	return chosen;
}

/** 3D photos: off, a button on each photo, or by themselves as they come into view. */
export type ParallaxMode = 'off' | 'button' | 'auto';

/** The stored setting, also as it was before Automatic (`true` for the button). */
export function readMode(value: unknown): ParallaxMode | undefined {
	if (value === true) return 'button';
	if (value === false) return 'off';
	return value === 'off' || value === 'button' || value === 'auto' ? value : undefined;
}
