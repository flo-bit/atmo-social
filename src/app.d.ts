// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

declare global {
	/** The installed onnxruntime-web version (`vite.config.ts`), for its runtime files. */
	const __ORT_VERSION__: string;
	/** Subresource integrity of its WebAssembly file, as installed (`vite.config.ts`). */
	const __ORT_WASM_INTEGRITY__: string;
}

export {};
