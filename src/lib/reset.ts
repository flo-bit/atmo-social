import { clearDeviceData } from './device.js';

declare global {
	interface Window {
		/** Installed by the optional live editor, not present in the ordinary app. */
		atmoLive?: { reset: (clearLocal: () => Promise<void>) => Promise<void> };
	}
}

/** One deliberate reload drops all in-memory state and returns to the home screen. */
export async function resetApp(): Promise<void> {
	if (window.atmoLive) await window.atmoLive.reset(clearDeviceData);
	else await clearDeviceData();
	window.location.replace('/');
}
