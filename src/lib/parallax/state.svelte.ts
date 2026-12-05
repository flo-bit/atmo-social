import { SvelteMap } from 'svelte/reactivity';

// Which photos are in 3D, shared by posts and the photo viewer. Nothing here loads the
// library; `load.ts` does, the first time a 3D button is pressed.

/** At most this many photos in 3D at once; turning on one more turns off the oldest. */
export const MOST = 3;

type Phase = 'loading' | 'ready';
/** By photo key (`source.ts`), in the order they were turned on. */
export const turnedOn = new SvelteMap<string, Phase>();

export const parallax = $state({
	/** False once the device turned out not to run it; the buttons go away. */
	works:
		typeof navigator !== 'undefined' &&
		typeof isSecureContext !== 'undefined' &&
		isSecureContext &&
		'gpu' in navigator
});

export function toggle(key: string) {
	if (turnedOn.has(key)) return void turnedOn.delete(key);
	while (turnedOn.size >= MOST) turnedOn.delete(turnedOn.keys().next().value!);
	turnedOn.set(key, 'loading');
	askForTilt();
}

export function ready(key: string) {
	if (turnedOn.get(key) === 'loading') turnedOn.set(key, 'ready');
}

/**
 * iOS asks before sharing the phone's tilt, and only from a tap: the press of the 3D button
 * itself, before anything is loaded. Elsewhere tilt needs no question, or there is none.
 */
function askForTilt() {
	const orientation = (globalThis as { DeviceOrientationEvent?: unknown })
		.DeviceOrientationEvent as { requestPermission?: () => Promise<string> } | undefined;
	if (typeof orientation?.requestPermission !== 'function') return;
	if (!matchMedia('(hover: none) and (pointer: coarse)').matches) return;
	orientation.requestPermission().catch(() => {});
}
