/**
 * The channel page on a phone fills the part of the window that can be seen: the player on
 * top, the chat in what is left, its message box at the bottom edge. An on-screen keyboard
 * does not resize the page (`dvh` keeps its value), only the visual viewport, so the height is
 * taken from there.
 */

/** Less of the window than this is missing for other reasons: a browser bar sliding in or out. */
const KEYBOARD = 150;

/** Whether an on-screen keyboard covers part of the window. */
export const keyboardOpen = (layoutHeight: number, visibleHeight: number) =>
	layoutHeight - visibleHeight > KEYBOARD;

/** The room under whatever is above the channel (the page's top bar), never less than none. */
export const channelHeight = (visibleHeight: number, top: number) =>
	Math.max(0, Math.round(visibleHeight - top));
