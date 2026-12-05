// The library, its runtime and its model, loaded the first time a 3D button is pressed and
// never before (`ParallaxLayer.svelte` imports this lazily).

import runtimeScript from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';

/**
 * ONNX Runtime's WebAssembly (`ort-wasm-simd-threaded.asyncify.wasm`, 29 MB) is over the largest
 * file Cloudflare serves as a static asset (25 MiB), so it comes from jsDelivr at the exact
 * version installed, checked against the hash of the installed copy (`vite.config.ts`): it runs
 * in this origin. Its script (`runtimeScript`) and the depth model (19 MB) are served from here.
 */
const WASM = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${__ORT_VERSION__}/dist/ort-wasm-simd-threaded.asyncify.wasm`;

/** The browser has no GPU for it: the 3D buttons can go. Any other failure may pass. */
export class NoGpu extends Error {}

let loading: Promise<void> | undefined;

export function load(): Promise<void> {
	loading ??= (async () => {
		const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
		if (!adapter) throw new NoGpu('No WebGPU adapter');
		const [library, ort, wasm] = await Promise.all([
			import('img-auto-parallax'),
			// The same module the library runs the model with (aliased in `vite.config.ts`).
			import('onnxruntime-web/webgpu'),
			fetch(WASM, { integrity: __ORT_WASM_INTEGRITY__, mode: 'cors' }).then((response) => {
				if (!response.ok) throw new Error(`Runtime: HTTP ${response.status}`);
				return response.arrayBuffer();
			})
		]);
		ort.env.wasm.wasmBinary = wasm;
		ort.env.wasm.wasmPaths = { mjs: new URL(runtimeScript, location.href).href };
		library.defineImgAutoParallax();
	})();
	loading.catch(() => (loading = undefined));
	return loading;
}
