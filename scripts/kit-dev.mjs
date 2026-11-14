// Switch between the published kit and a local checkout: `pnpm kit:local`, `pnpm kit:registry`.
// Local mode only relinks node_modules; package.json and the lockfile are never changed.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const installed = join(root, 'node_modules/@atmo-dev/kit');

function localKit() {
	if (process.env.CI && !['false', '0'].includes(process.env.CI.toLowerCase()))
		throw new Error('Local kit mode is disabled in CI.');
	const directory = resolve(root, process.env.ATMO_KIT_PATH || '../../00-atmo-kit/kit');
	let manifest;
	try {
		manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'));
	} catch {
		throw new Error(`No kit checkout at ${directory}. Set ATMO_KIT_PATH to its package directory.`);
	}
	if (manifest.name !== '@atmo-dev/kit') throw new Error(`${directory} is not @atmo-dev/kit.`);
	for (const file of ['dist/index.js', 'dist/index.d.ts', 'dist/theme.css'])
		if (!existsSync(join(directory, file)))
			throw new Error(`Missing ${file} in ${directory}. Run pnpm install and pnpm prepack there.`);
	return realpathSync(directory);
}

try {
	const mode = process.argv[2];
	if (mode === 'local') {
		if (!existsSync(dirname(installed))) throw new Error('Run pnpm install first.');
		const kit = localKit();
		rmSync(installed, { recursive: true, force: true });
		symlinkSync(kit, installed, 'dir');
		console.log(`Using local kit: ${kit}`);
	} else if (mode === 'registry') {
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
		console.log('Using the published kit from pnpm-lock.yaml.');
	} else throw new Error('Use pnpm kit:local or pnpm kit:registry.');
	console.log('Restart the dev server after switching kit modes.');
} catch (error) {
	console.error(error.message);
	process.exitCode = 1;
}
