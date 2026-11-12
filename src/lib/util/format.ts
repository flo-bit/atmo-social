const compactFormat = new Intl.NumberFormat('en', {
	notation: 'compact',
	maximumFractionDigits: 1
});
export const compact = (n: number | undefined) => compactFormat.format(n ?? 0);
export const plural = (n: number, one: string, many = one + 's') => (n === 1 ? one : many);

/** Short relative time: now, 5m, 3h, 2d, then a date. */
export function ago(iso: string | undefined, now = Date.now()): string {
	if (!iso) return '';
	const t = Date.parse(iso);
	if (Number.isNaN(t)) return '';
	const s = Math.max(0, (now - t) / 1000);
	if (s < 60) return 'now';
	if (s < 3600) return `${Math.floor(s / 60)}m`;
	if (s < 86400) return `${Math.floor(s / 3600)}h`;
	if (s < 86400 * 30) return `${Math.floor(s / 86400)}d`;
	const d = new Date(t);
	return d.toLocaleDateString('en', {
		month: 'short',
		day: 'numeric',
		year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric'
	});
}
export function fullDate(iso: string | undefined): string {
	if (!iso) return '';
	const d = new Date(iso);
	if (Number.isNaN(d.getTime())) return '';
	return d.toLocaleString('en', { dateStyle: 'long', timeStyle: 'short' });
}
export function clock(iso: string): string {
	return new Date(iso).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
}
export function day(iso: string): string {
	return new Date(iso).toLocaleDateString('en', {
		weekday: 'short',
		month: 'short',
		day: 'numeric'
	});
}
export const displayName = (a: { displayName?: string; handle: string }) =>
	a.displayName?.trim() || a.handle;
