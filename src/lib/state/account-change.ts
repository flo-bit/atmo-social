/**
 * What is held in memory for the account on screen, outside the caches the session clears
 * itself, registers here to be dropped when that account changes (a switch, a sign-out, an
 * expired login). Kept apart from the session so that such state can read the session without
 * the session importing it.
 */
const resets = new Set<() => void>();
export const onAccountChange = (reset: () => void) => void resets.add(reset);
export function accountChanged() {
	for (const reset of resets) reset();
}
