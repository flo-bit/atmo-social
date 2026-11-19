// Switch a library between its published version and a local checkout:
// `pnpm kit:local`, `pnpm kit:registry`, `pnpm oauth:local`, `pnpm oauth:registry`.
// Local mode only relinks node_modules; package.json and the lockfile are never changed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const libraries = {
	kit: {
		name: '@atmo-dev/kit',
		env: 'ATMO_KIT_PATH',
		path: '../../00-atmo-kit/kit',
		files: ['dist/index.js', 'dist/index.d.ts', 'dist/theme.css'],
		build: 'pnpm prepack'
	},
	oauth: {
		name: '@svelte-atproto/oauth',
		env: 'SVELTE_ATPROTO_OAUTH_PATH',
		path: '../../04-svelte-atproto/svelte-atproto-oauth',
		files: ['dist/browser/index.mjs', 'dist/browser/index.d.mts'],
		build: 'pnpm build'
	}
};

function checkout(library) {
	if (process.env.CI && !['false', '0'].includes(process.env.CI.toLowerCase()))
		throw new Error('Local mode is disabled in CI.');
	const directory = resolve(root, process.env[library.env] || library.path);
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
	} catch {
		throw new Error(
			`No checkout at ${directory}. Set ${library.env} to the ${library.name} package directory.`
		);
	}
	if (manifest.name !== library.name) throw new Error(`${directory} is not ${library.name}.`);
	for (const file of library.files)
		if (!existsSync(join(directory, file)))
			throw new Error(
				`Missing ${file} in ${directory}. Run pnpm install and ${library.build} there.`
			);
	return realpathSync(directory);
}

try {
	const [key, mode] = process.argv.slice(2);
	const library = libraries[key];
	if (!library || !['local', 'registry'].includes(mode))
		throw new Error('Use pnpm kit:local, kit:registry, oauth:local or oauth:registry.');
	const installed = join(root, 'node_modules', library.name);
	if (mode === 'local') {
		if (!existsSync(dirname(installed))) throw new Error('Run pnpm install first.');
		const directory = checkout(library);
		rmSync(installed, { recursive: true, force: true });
		symlinkSync(directory, installed, 'dir');
		console.log(`Using local ${library.name}: ${directory}`);
	} else {
		const pnpm = process.env.npm_execpath;
		if (!pnpm) throw new Error("Run this through pnpm to use the project's pnpm version.");
		rmSync(installed, { recursive: true, force: true });
		const script = /\.(?:c|m)?js$/.test(pnpm);
		const args = ['install', '--frozen-lockfile'];
		const result = spawnSync(script ? process.execPath : pnpm, script ? [pnpm, ...args] : args, {
			cwd: root,
			stdio: 'inherit'
		});
		if (result.error) throw result.error;
		if (result.status !== 0) throw new Error('pnpm install failed.');
		console.log(`Using the published ${library.name} from pnpm-lock.yaml.`);
	}
	console.log('Restart the dev server after switching.');
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
