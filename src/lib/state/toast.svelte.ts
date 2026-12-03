/** Something the reader can do about what a notice says, e.g. take it back. */
export type ToastAction = { label: string; run: () => void };
export type Toast = { id: number; text: string; action?: ToastAction };
let next = 1;
export const toasts = $state<Toast[]>([]);
export function dismissToast(id: number) {
	const i = toasts.findIndex((t) => t.id === id);
	if (i >= 0) toasts.splice(i, 1);
}
export function toast(text: string, action?: ToastAction) {
	const id = next++;
	toasts.push({ id, text, action });
	// One with something to press stays long enough to be reached.
	setTimeout(() => dismissToast(id), action ? 7000 : 3500);
}
