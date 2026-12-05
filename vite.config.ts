import { defineConfig } from 'vitest/config';
import tailwindcss from '@tailwindcss/vite';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { searchForWorkspaceRoot, type Plugin } from 'vite';

// The installed libraries, which `pnpm kit:local` and `pnpm oauth:local` point at checkouts
// outside this project.
const require = createRequire(import.meta.url);
const kitRoot = dirname(dirname(require.resolve('@atmo-dev/kit/theme.css')));
const oauthRoot = dirname(dirname(dirname(require.resolve('@svelte-atproto/oauth/browser'))));
// 3D photos (src/lib/parallax): ONNX Runtime's build that loads its WebAssembly from where it
// is told (`load.ts`). The default one would put its 29 MB file into the app, over the largest
// file Cloudflare serves. That file comes from jsDelivr, checked against the installed copy.
const ortDist = dirname(require.resolve('onnxruntime-web/webgpu'));
const ortVersion: string = JSON.parse(
	readFileSync(join(dirname(ortDist), 'package.json'), 'utf8')
).version;
const ortWasmIntegrity = `sha384-${createHash('sha384')
	.update(readFileSync(join(ortDist, 'ort-wasm-simd-threaded.asyncify.wasm')))
	.digest('base64')}`;

/**
 * The library builds in a second model (FastDepth, 5 MB) that nothing here asks for; without
 * this, every build ships it. It points at nothing instead.
 */
function skipFastDepth(): Plugin {
	return {
		name: 'atmo-skip-fastdepth',
		enforce: 'pre',
		transform(code, id) {
			if (!/img-auto-parallax\/dist\/models-[^/]*\.mjs$/.test(id)) return;
			return code.replace(
				'new URL("../models/fastdepth-320x256.onnx", import.meta.url)',
				'"data:,fastdepth-not-included"'
			);
		}
	};
}

/**
 * The Worker's own routes (`/api/*`, `src/worker`), answered by the dev server too, the same
 * code without Cloudflare's cache. The production build is static; the Worker serves them there.
 */
function workerRoutes(): Plugin {
	return {
		name: 'atmo-worker-routes',
		configureServer(server) {
			server.middlewares.use(async (req, res, next) => {
				if (!req.url?.startsWith('/api/')) return next();
				try {
					const { default: worker } = await server.ssrLoadModule('/src/worker/index.ts');
					const request = new Request(new URL(req.url, `http://${req.headers.host}`), {
						method: req.method
					});
					const response: Response = await worker.fetch(request, {}, { waitUntil: () => {} });
					res.statusCode = response.status;
					response.headers.forEach((value, name) => res.setHeader(name, value));
					res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
				} catch (error) {
					next(error);
				}
			});
		}
	};
}

export default defineConfig({
	resolve: {
		dedupe: ['svelte', 'bits-ui'],
		alias: [{ find: /^onnxruntime-web\/webgpu$/, replacement: join(ortDist, 'ort.webgpu.min.mjs') }]
	},
	define: {
		__ORT_VERSION__: JSON.stringify(ortVersion),
		__ORT_WASM_INTEGRITY__: JSON.stringify(ortWasmIntegrity)
	},
	// The event UI imports a map worker by URL, which the dependency optimizer cannot bundle.
	// Two of its dependencies are bundled all the same. The date library has to be the one
	// copy bits-ui also uses: date fields do not recognise values from a second copy, and the
	// event editor fails to render. The markdown parser pulls in a CommonJS module that the
	// browser cannot load unbundled.
	optimizeDeps: {
		// The 3D photos' library finds its model next to its own files, which bundling loses.
		exclude: ['@atmo-dev/kit/events', '@atmo-dev/kit/events-data', 'img-auto-parallax'],
		include: ['@atmo-dev/kit > @internationalized/date', '@atmo-dev/kit > mdast-util-from-markdown']
	},
	// OAuth loopback requires the literal IPv4 address; the port must not silently change.
	server: {
		host: '127.0.0.1',
		port: Number(process.env.PORT) || 5173,
		strictPort: true,
		fs: { allow: [searchForWorkspaceRoot(process.cwd()), kitRoot, oauthRoot] }
	},
	plugins: [
		workerRoutes(),
		skipFastDepth(),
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
			},
			{
				// Runes and their subscriptions as in a browser (Svelte's client runtime), no DOM.
				extends: './vite.config.ts',
				resolve: process.env.VITEST ? { conditions: ['browser'] } : undefined,
				test: {
					name: 'client',
					environment: './scripts/vitest/client-environment.ts',
					include: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
