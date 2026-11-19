import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { searchForWorkspaceRoot } from 'vite';

// The installed libraries, which `pnpm kit:local` and `pnpm oauth:local` point at checkouts
// outside this project.
const require = createRequire(import.meta.url);
const kitRoot = dirname(dirname(require.resolve('@atmo-dev/kit/theme.css')));
const oauthRoot = dirname(dirname(dirname(require.resolve('@svelte-atproto/oauth/browser'))));

export default defineConfig({
	resolve: { dedupe: ['svelte', 'bits-ui'] },
	// The event UI imports a map worker by URL, which the dependency optimizer cannot bundle.
	// Two of its dependencies are bundled all the same. The date library has to be the one
	// copy bits-ui also uses: date fields do not recognise values from a second copy, and the
	// event editor fails to render. The markdown parser pulls in a CommonJS module that the
	// browser cannot load unbundled.
	optimizeDeps: {
		exclude: ['@atmo-dev/kit/events', '@atmo-dev/kit/events-data'],
		include: ['@atmo-dev/kit > @internationalized/date', '@atmo-dev/kit > mdast-util-from-markdown']
	},
	// OAuth loopback requires the literal IPv4 address; the port must not silently change.
	server: {
		host: '127.0.0.1',
		port: Number(process.env.PORT) || 5173,
		strictPort: true,
		fs: { allow: [searchForWorkspaceRoot(process.cwd()), kitRoot, oauthRoot] }
	},
	// The semantic search trial runs models with onnxruntime, whose 26 MB runtime the bundler
	// would copy into the build: more than a static host accepts per file (25 MB here), and
	// unused, since the library fetches the runtime from its CDN and keeps it in the browser.
	worker: {
		plugins: () => [
			{
				name: 'omit-onnx-runtime',
				generateBundle(_, bundle) {
					for (const name of Object.keys(bundle))
						if (/ort-wasm[^/]*\.wasm$/.test(name)) delete bundle[name];
				}
			}
		]
	},
	plugins: [
		tailwindcss(),
		sveltekit({
			// The same cached shell must boot at every offline deep link.
			paths: { relative: false },
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Single-page app: every route falls back to the client router.
			adapter: adapter({ fallback: 'index.html' })
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'unit',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
