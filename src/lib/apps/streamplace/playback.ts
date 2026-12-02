/**
 * One stream plays at a time. Whatever starts playing claims playback and the one playing
 * before stops. `release` gives it up again, e.g. when a player is removed.
 */
let current: { stop: () => void } | null = null;

export function claimPlayback(stop: () => void) {
	const self = { stop };
	if (current && current !== self) current.stop();
	current = self;
	return () => {
		if (current === self) current = null;
	};
}

/** Stops whatever is playing. */
export function stopPlayback() {
	const playing = current;
	current = null;
	playing?.stop();
}
