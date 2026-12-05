import { MediaQuery, SvelteMap, SvelteSet } from 'svelte/reactivity';
import { settings } from '#lib/state/ui.svelte.js';
import { pick, type Candidate } from './pick.js';

// Which photos are in 3D, shared by posts and the photo viewer. Nothing here loads the
// library; `load.ts` does, the first time a photo turns 3D.

/** At most this many photos in 3D at once. */
export const MOST = 3;

type Phase = 'loading' | 'ready';
/** Turned on with the button, by photo key (`source.ts`), in the order they were turned on. */
export const turnedOn = new SvelteMap<string, Phase>();
/** In Automatic: the photos in 3D now (`schedule`), and how far each has got. */
const automatic = new SvelteMap<string, Phase>();
/** In Automatic: photos turned off with their button, for the rest of the session. */
export const turnedOff = new SvelteSet<string>();
/** In Automatic: flat photos asked for with their button, which come before the others. */
const wanted = new SvelteSet<string>();

export const parallax = $state({
	/** False once the device turned out not to run it; the buttons go away. */
	works:
		typeof navigator !== 'undefined' &&
		typeof isSecureContext !== 'undefined' &&
		isSecureContext &&
		'gpu' in navigator,
	/** In Automatic, loading failed once: nothing more is tried until the page reloads. */
	stopped: false
});

const still = new MediaQuery('(prefers-reduced-motion: reduce)', false);
const touch = new MediaQuery('(hover: none) and (pointer: coarse)', false);

/**
 * Whether photos turn 3D by themselves. Not with reduced motion: a photo moving that nobody
 * asked to move is what that setting is for, so there it is the button. Not with Save-Data
 * either: the first one downloads about 25 MB, so the reader chooses it with the button.
 */
export function isAutomatic() {
	if (settings.parallax !== 'auto') return false;
	if (still.current) return false;
	const connection = (globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)
		?.connection;
	return !connection?.saveData;
}

/** The photo's 3D state: `loading` and `ready` are on, undefined is flat. */
export function phase(key: string): Phase | undefined {
	return isAutomatic() ? automatic.get(key) : turnedOn.get(key);
}

/** The 3D button: on and off, or in Automatic off and back on for this photo. */
export function toggle(key: string) {
	if (isAutomatic()) {
		if (automatic.has(key)) {
			turnedOff.add(key);
			wanted.delete(key);
		} else {
			turnedOff.delete(key);
			wanted.add(key);
		}
		askForTilt();
		reschedule();
		return;
	}
	if (turnedOn.has(key)) return void turnedOn.delete(key);
	while (turnedOn.size >= MOST) turnedOn.delete(turnedOn.keys().next().value!);
	turnedOn.set(key, 'loading');
	askForTilt();
}

export function ready(key: string) {
	if (turnedOn.get(key) === 'loading') turnedOn.set(key, 'ready');
	if (automatic.get(key) === 'loading') automatic.set(key, 'ready');
}

/**
 * A photo that could not be shown in 3D: off. In Automatic, `everywhere` (the library or the
 * model would not load) stops it for the session rather than trying with each photo.
 */
export function failed(key: string, everywhere = false) {
	turnedOn.delete(key);
	if (!automatic.delete(key)) return;
	if (everywhere) parallax.stopped = true;
	else turnedOff.add(key);
	reschedule();
}

// ---- Automatic ---------------------------------------------------------------------------

/** In view this long before a photo turns 3D, so photos scrolled past start nothing. */
export const DWELL = 400;

type Watched = { key: string; node: Element; first: boolean; since?: number };
const watched = new Set<Watched>();
let observer: IntersectionObserver | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Follow a photo for Automatic: `node` is the photo as shown, `first` for the photo viewer's.
 * Returns the function that stops following it.
 */
export function watch(key: string, node: Element, first = false) {
	const entry: Watched = { key, node, first };
	watched.add(entry);
	observer ??= new IntersectionObserver(
		(entries) => {
			const now = performance.now();
			for (const { target, intersectionRatio, intersectionRect, rootBounds } of entries) {
				// Half the photo in view, or (for one taller than the window) half the window.
				const covers = rootBounds && intersectionRect.height >= rootBounds.height / 2;
				const inView = intersectionRatio >= 0.5 || !!covers;
				for (const item of watched)
					if (item.node === target) item.since = inView ? (item.since ?? now) : undefined;
			}
			reschedule();
		},
		{ threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 1] }
	);
	observer.observe(node);
	return () => {
		watched.delete(entry);
		observer?.unobserve(node);
		reschedule();
	};
}

function reschedule() {
	clearTimeout(timer);
	timer = setTimeout(schedule, 50);
}

if (typeof window !== 'undefined') {
	addEventListener(
		'scroll',
		() => {
			if (watched.size) reschedule();
		},
		{ passive: true, capture: true }
	);
	// In Automatic nothing was tapped to turn a photo 3D; the first tap on a photo asks for tilt.
	addEventListener(
		'click',
		(event) => {
			if (
				event.target instanceof Element &&
				event.target.closest('[data-photo], [data-lightbox-photo]')
			)
				askForTiltOnce();
		},
		true
	);
}

/** Choose the photos in 3D: in view long enough, nearest the middle, at most `MOST`. */
function schedule() {
	if (!isAutomatic() || !parallax.works || parallax.stopped) {
		automatic.clear();
		return;
	}
	const now = performance.now();
	const middle = innerHeight / 2;
	const candidates: Candidate[] = [];
	let waiting = Infinity;
	for (const item of watched) {
		if (item.since === undefined) continue;
		const due = item.since + DWELL - now;
		const asked = wanted.has(item.key);
		// Already in 3D or asked for stays a candidate; a newcomer waits for its dwell.
		if (due > 0 && !automatic.has(item.key) && !asked) {
			waiting = Math.min(waiting, due);
			continue;
		}
		const box = item.node.getBoundingClientRect();
		candidates.push({
			key: item.key,
			distance: Math.abs(box.top + box.height / 2 - middle),
			first: item.first || asked
		});
	}
	const chosen = pick(candidates, turnedOff, MOST);
	for (const key of automatic.keys()) if (!chosen.has(key)) automatic.delete(key);
	for (const key of chosen) if (!automatic.has(key)) automatic.set(key, 'loading');
	if (waiting < Infinity) timer = setTimeout(schedule, waiting + 10);
}

$effect.root(() => {
	$effect(() => {
		// The setting changed, here or in another tab.
		void settings.parallax;
		reschedule();
	});
});

/**
 * iOS asks before sharing the phone's tilt, and only from a tap: the press of a 3D button,
 * or in Automatic the first tap on a photo (`askForTiltOnce`). Elsewhere tilt needs no
 * question, or there is none.
 */
function askForTilt() {
	const orientation = (globalThis as { DeviceOrientationEvent?: unknown })
		.DeviceOrientationEvent as { requestPermission?: () => Promise<string> } | undefined;
	if (typeof orientation?.requestPermission !== 'function') return;
	if (!touch.current) return;
	orientation.requestPermission().catch(() => {});
}

let asked = false;
/** In Automatic, a tap on a photo asks for tilt once; before that, scrolling moves photos. */
export function askForTiltOnce() {
	if (asked || !isAutomatic()) return;
	asked = true;
	askForTilt();
}
