/**
 * Runs `callback` when a link inside `node` is followed. In-app links navigate on mouse
 * press (see navigateOnIntent), which removes them before their click arrives, so a plain
 * press counts as well as a click (keyboard, touch, modified clicks). May run twice for
 * one opening; callbacks must not mind.
 */
export function opened(node: HTMLElement, callback: () => void) {
	const onLink = (event: Event) => !!(event.target as Element | null)?.closest?.('a[href]');
	const press = (event: MouseEvent) => {
		const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
		if (event.button === 0 && !modified && onLink(event)) callback();
	};
	const click = (event: MouseEvent) => {
		if (onLink(event)) callback();
	};
	node.addEventListener('mousedown', press);
	node.addEventListener('click', click);
	return {
		update(next: () => void) {
			callback = next;
		},
		destroy() {
			node.removeEventListener('mousedown', press);
			node.removeEventListener('click', click);
		}
	};
}
