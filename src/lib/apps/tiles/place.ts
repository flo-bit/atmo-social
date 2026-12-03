/**
 * Where the install button sits on a tile card, in pixels from the top of `frame`. Kit's player
 * has no place for a button of the app's, so it sits on the line that names the author, wherever
 * that is in the card (Kit may add a line under it, why the mini-app could not start), centred on
 * the line's text, which ends the line: 7px above its bottom. Undefined when the line cannot be
 * found: the button then sits at the card's foot.
 */
export function installTop(frame: HTMLElement): number | undefined {
	const credit = frame.querySelector<HTMLElement>('[data-tile] span.border-t');
	return credit
		? credit.getBoundingClientRect().bottom - frame.getBoundingClientRect().top - 7 - 16
		: undefined;
}

/** The height of the page's own top bar, where one is shown: a running mini-app's bar stops under it. */
export function headerHeight(): number {
	const shown = [
		...document.querySelectorAll<HTMLElement>('[data-page-header], [data-top-bar]')
	].find((node) => node.getClientRects().length > 0);
	return shown?.offsetHeight ?? 0;
}
