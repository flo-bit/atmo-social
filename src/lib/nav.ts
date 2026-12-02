/** The most entries the phone's bottom bar holds; 320 px wide fits five. */
export const BAR_MAX = 5;

/** The main destinations kept in the bar for a signed-in reader; the rest are in the menu. */
const SIGNED_IN_BAR = ['Home', 'Messages', 'Notifications', 'Profile'];

/**
 * The phone's bottom bar. Signed out, it shows everything while that fits; with more apps, the
 * apps step into the menu, reached from the `more` entry.
 */
export function phoneBar<T extends { label: string }>(
	items: T[],
	{ signedIn, apps, more, signIn }: { signedIn: boolean; apps: number; more: T; signIn: T }
): T[] {
	if (signedIn) return items.filter((item) => SIGNED_IN_BAR.includes(item.label));
	const all = [...items, signIn];
	if (all.length <= BAR_MAX) return all;
	// Apps come after Home and Search; the fixed entries stay, and the menu holds the rest.
	const fixed = [...items.slice(0, 2), ...items.slice(2 + apps)];
	return [...fixed, more, signIn].slice(-BAR_MAX);
}
