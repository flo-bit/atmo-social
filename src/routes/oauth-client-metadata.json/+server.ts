import { json } from '@sveltejs/kit';
import { auth } from '#lib/atproto.js';

export const prerender = true;

export function GET() {
	if (!import.meta.env.DEV && !import.meta.env.VITE_ORIGIN)
		console.warn(
			'\nVITE_ORIGIN is not set: this build cannot sign in when deployed. See docs/deployment.md.\n'
		);
	return json({ ...auth.metadata, client_name: 'atmo.social' });
}
