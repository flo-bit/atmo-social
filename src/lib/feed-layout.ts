let observer: ResizeObserver | undefined;
const pending = new Map<HTMLElement, number>();
let frame = 0;
function applyMeasurements() {
	frame = 0;
	for (const [row, height] of pending) {
		if (!row.isConnected) continue;
		const size = `auto ${height}px`;
		if (row.style.containIntrinsicBlockSize !== size) row.style.containIntrinsicBlockSize = size;
		if (!row.style.contentVisibility) row.style.contentVisibility = 'auto';
	}
	pending.clear();
}

/**
 * Keep real row heights when the browser skips offscreen layout. Rows get containment
 * only after their first layout, so an estimated height never shifts the scroll position.
 * The DOM, decoded images, selection, find-in-page and focus remain available.
 */
export function retainRowLayout(node: HTMLElement) {
	if (!CSS.supports('content-visibility', 'auto')) return;
	// Safari renders a skipped row only once it is already on screen, so every row would
	// pop in while scrolling.
	if ('GestureEvent' in window) return;
	observer ??= new ResizeObserver((entries) => {
		for (const entry of entries) {
			const height = entry.contentBoxSize[0]?.blockSize;
			if (!height) continue; // display:none on a retained Home/feed is not its real height.
			pending.set(entry.target as HTMLElement, height);
		}
		// Applying containment from inside ResizeObserver can trigger another resize
		// notification in the same delivery loop. Batch writes into the next frame.
		if (pending.size && !frame) frame = requestAnimationFrame(applyMeasurements);
	});
	observer.observe(node);
	return () => {
		observer!.unobserve(node);
		pending.delete(node);
	};
}
