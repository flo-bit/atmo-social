import { json } from '@sveltejs/kit';
import { auth } from '#lib/atproto.js';

export const prerender = true;
export const GET = () => json({ ...auth.metadata, client_name: 'Atmo Social' });
