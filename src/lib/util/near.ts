/** Calls `seen` once, when the element first comes within `margin` pixels of the window. */
export function whenNear(seen: () => void, margin = 200) {
	return (node: Element) => {
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				observer.disconnect();
				seen();
			},
			{ rootMargin: `${margin}px 0px` }
		);
		observer.observe(node);
		return () => observer.disconnect();
	};
}
