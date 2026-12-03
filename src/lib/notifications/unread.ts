/** A first page as it was loaded. */
export type Top = {
	/** When it was asked for, in ms. */
	requestedAt: number;
	/** When the newest notification in it was indexed, in ms; undefined when it had none. */
	newestAt: number | undefined;
};

/** The service leaves the last few seconds out of the list, and clocks differ. */
export const SAFETY = 10_000;

/**
 * Up to when a loaded first page counts as seen.
 *
 * Not up to the time of the request: a notification from just before it may not have been in
 * the list yet, and would be marked as seen without ever being shown. It goes past the newest
 * one shown, though, to shortly before the request, so that something the service counts but
 * never lists (a like of a deleted post) does not keep the unread count up for good.
 */
export function seenUpTo(top: Top): Date {
	return new Date(Math.max(top.newestAt ?? -Infinity, top.requestedAt - SAFETY));
}

/** What to do when the unread count says there is something new while the list is open. */
export function onArrival(count: number, scrollY: number): 'load' | 'offer' | null {
	if (count <= 0) return null;
	// Near the top the list can take new rows; further down they would move what is being read.
	return scrollY < 200 ? 'load' : 'offer';
}

/**
 * Resolves once `ready` holds, or after `timeout` ms without it. For a decision that needs
 * something still loading: better to wait a moment than to decide without it, and better to
 * go on without it than to wait for good.
 */
export function whenReady(ready: () => boolean, timeout = 10_000, step = 50): Promise<void> {
	if (ready()) return Promise.resolve();
	return new Promise((resolve) => {
		const started = Date.now();
		const timer = setInterval(() => {
			if (!ready() && Date.now() - started < timeout) return;
			clearInterval(timer);
			resolve();
		}, step);
	});
}
