/**
 * The phone's bottom bar holds fixed entries only. Apps, and everything else, are in the menu
 * (the drawer), opened from the top bar or with a swipe.
 */
const BAR = {
	signedIn: ['Home', 'Messages', 'Notifications', 'Profile'],
	signedOut: ['Home', 'Search', 'Settings']
};

/** The bottom bar: the fixed entries of the navigation, and Sign in for a reader signed out. */
export function phoneBar<T extends { label: string }>(
	items: T[],
	{ signedIn, signIn }: { signedIn: boolean; signIn: T }
): T[] {
	const fixed = items.filter((item) =>
		BAR[signedIn ? 'signedIn' : 'signedOut'].includes(item.label)
	);
	return signedIn ? fixed : [...fixed, signIn];
}
