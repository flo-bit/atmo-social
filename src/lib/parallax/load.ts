// The library, its runtime and its model, loaded the first time a 3D button is pressed and
// never before (`ParallaxImage.svelte` imports this lazily).

/**
 * ONNX Runtime's WebGPU build (`ort-wasm-simd-threaded.asyncify.wasm`) is 29 MB, over the
 * largest file Cloudflare serves as a static asset (25 MiB), so it comes from jsDelivr at the
 * exact version installed. The depth model (19 MB) is served from here with the app.
 */
const RUNTIME = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${__ORT_VERSION__}/dist/`;

let loading: Promise<void> | undefined;

export function load(): Promise<void> {
	loading ??= (async () => {
		const { configure, defineImgAutoParallax } = await import('img-auto-parallax');
		configure({ wasmPaths: RUNTIME });
		defineImgAutoParallax();
	})();
	loading.catch(() => (loading = undefined));
	return loading;
}
