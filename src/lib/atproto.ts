import { createAtprotoBrowserAuth } from '@svelte-atproto/oauth/browser';

export const SCOPE = 'atproto transition:generic transition:chat.bsky';

export const auth = createAtprotoBrowserAuth({
	origin: import.meta.env.VITE_ORIGIN ?? 'http://127.0.0.1:5173',
	scope: SCOPE,
	// The loopback redirect follows whichever port the dev server runs on.
	devPort: Number(globalThis.location?.port) || 5173,
	signupPDS: 'https://bsky.social'
});
