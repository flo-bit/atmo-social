import { parseTilePointer, type TilePointer } from '@atmo-dev/kit/tiles-data';
import { parseAtUri } from '#lib/util/uri.js';
import {
	installRecord,
	installedTiles,
	listInstalls,
	type Listed,
	type TileInstall
} from './installs.js';

/** What the list of installs needs from the app: the account, its server, and a way to say things. */
export type InstallsBackend = {
	/** The signed-in account, or null. */
	account(): string | null;
	list(repo: string, cursor: string | undefined): Promise<Listed>;
	create(repo: string, record: Record<string, unknown>, rkey?: string): Promise<{ uri: string }>;
	remove(repo: string, rkey: string): Promise<void>;
	/** The CID of the tile's record as it stands now. Null: there is no such tile. */
	current(tile: TilePointer): Promise<string | null>;
	notify(text: string, action?: { label: string; run: () => void }): void;
};

const NOT_INSTALLED = 'Could not install. Try again.';
/** How long a failed reading of the list is left alone, at first and at most. */
export const RETRY_AFTER = 10_000;
export const RETRY_AT_MOST = 5 * 60_000;

/**
 * The mini-apps the signed-in account has installed. One list for the whole app: every
 * install button and the library read it, and installing or uninstalling edits it in place,
 * at once, and takes the edit back if the account's server refuses it.
 *
 * It is read once, when something first asks (`load`), and again for another account.
 */
export class TileInstalls {
	#backend: InstallsBackend;
	/** The account the list was read for. */
	#did = $state<string | null>(null);
	#records = $state.raw<TileInstall[] | undefined>();
	#failed = $state(false);
	#reading: Promise<void> | undefined;
	/** After failed readings: how many in a row, and when the list may be asked for again. */
	#failures = 0;
	#retryAt = 0;
	/** Counts accounts and fresh readings, so that a late answer for an earlier one is dropped. */
	#turn = 0;
	/** Tiles being installed or uninstalled: a second press meanwhile does nothing. */
	#busy = new Set<string>();

	constructor(backend: InstallsBackend) {
		this.#backend = backend;
	}

	get #mine() {
		const did = this.#backend.account();
		return did !== null && did === this.#did ? this.#records : undefined;
	}

	/** One entry per installed tile, latest first. Undefined until the list has been read. */
	get tiles(): TileInstall[] | undefined {
		const records = this.#mine;
		return records && installedTiles(records);
	}

	/** The list could not be read. */
	get failed() {
		return this.#failed && this.#backend.account() === this.#did;
	}

	/** Whether a tile is installed. Undefined until that is known. */
	installed(uri: string): boolean | undefined {
		return this.#mine?.some((install) => install.tile.uri === uri);
	}

	/**
	 * Reads the list unless it has been read for this account. Call it from an effect or a
	 * handler. After a failed reading it is not asked for again at once, however many buttons
	 * come on screen: one reading, shared, after a pause that doubles with each failure
	 * (`RETRY_AFTER`, at most `RETRY_AT_MOST`). `now` asks regardless: the reader pressed something.
	 */
	load(now = false): Promise<void> {
		const did = this.#backend.account();
		if (!did) return Promise.resolve();
		if (did !== this.#did) {
			this.#turn++;
			this.#did = did;
			this.#records = undefined;
			this.#reading = undefined;
			this.#failures = 0;
			this.#retryAt = 0;
		}
		if (!this.#reading && !now && Date.now() < this.#retryAt) return Promise.resolve();
		return (this.#reading ??= this.#read(did));
	}

	/** Reads the list again, e.g. after a pull down. */
	reload(): Promise<void> {
		// Not under a change being written: its answer belongs to the list as it is.
		if (this.#busy.size) return this.load();
		this.#turn++;
		this.#reading = undefined;
		return this.load(true);
	}

	async #read(did: string) {
		const turn = this.#turn;
		this.#failed = false;
		try {
			const found = await listInstalls((cursor) => this.#backend.list(did, cursor));
			if (turn !== this.#turn) return;
			this.#records = found;
			this.#failures = 0;
		} catch {
			if (turn !== this.#turn) return;
			this.#failed = true;
			// Asked for again by whatever needs it next, once the pause is over.
			this.#reading = undefined;
			this.#retryAt = Date.now() + Math.min(RETRY_AFTER * 2 ** this.#failures++, RETRY_AT_MOST);
		}
	}

	/** Changes the list, unless it has become another account's meanwhile. */
	#edit(turn: number, change: (records: TileInstall[]) => TileInstall[]) {
		if (turn === this.#turn && this.#records) this.#records = change(this.#records);
	}

	async #once(uri: string, run: (did: string, turn: number) => Promise<boolean>) {
		const did = this.#backend.account();
		if (!did || this.#busy.has(uri)) return false;
		this.#busy.add(uri);
		try {
			await this.load(true);
			if (did !== this.#backend.account()) return false;
			return await run(did, this.#turn);
		} finally {
			this.#busy.delete(uri);
		}
	}

	/** Writes the record after showing it in the list, and takes it out again on failure. */
	async #write(
		did: string,
		turn: number,
		shown: TileInstall,
		write: () => Promise<TileInstall>,
		failure = NOT_INSTALLED
	) {
		this.#edit(turn, (records) => [shown, ...records]);
		try {
			const written = await write();
			this.#edit(turn, (records) => records.map((entry) => (entry === shown ? written : entry)));
			return true;
		} catch (error) {
			this.#edit(turn, (records) => records.filter((entry) => entry !== shown));
			if (did === this.#backend.account())
				this.#backend.notify(error instanceof Gone ? error.message : failure);
			return false;
		}
	}

	/**
	 * Installs a tile: reads its record first, so that what is written names the record as it
	 * stands (its current CID) and nothing that is not a tile gets installed.
	 */
	install(tile: TilePointer): Promise<boolean> {
		return this.#once(tile.uri, async (did, turn) => {
			if (!this.#mine) {
				this.#backend.notify(NOT_INSTALLED);
				return false;
			}
			if (this.installed(tile.uri)) return true;
			const createdAt = new Date().toISOString();
			const done = await this.#write(
				did,
				turn,
				{ rkey: '', tile: { uri: tile.uri }, createdAt },
				async () => {
					const cid = await this.#backend.current(tile);
					if (!cid) throw new Gone();
					const { uri } = await this.#backend.create(did, installRecord(tile, cid, createdAt));
					return { rkey: parseAtUri(uri)?.rkey ?? '', tile: { uri: tile.uri, cid }, createdAt };
				}
			);
			if (done) this.#backend.notify('Installed');
			return done;
		});
	}

	/**
	 * Uninstalls a tile: deletes every install record of it, in case two devices each wrote
	 * one. Nothing is asked; the notice offers to undo it.
	 */
	uninstall(uri: string): Promise<boolean> {
		return this.#once(uri, async (did, turn) => {
			const mine = (this.#mine ?? []).filter((install) => install.tile.uri === uri);
			if (!mine.length) return !!this.#mine;
			this.#edit(turn, (records) => records.filter((install) => install.tile.uri !== uri));
			const left = [...mine];
			try {
				for (const install of mine) {
					await this.#backend.remove(did, install.rkey);
					left.shift();
				}
			} catch {
				// What is still on the server is still installed.
				this.#edit(turn, (records) => [...left, ...records]);
				if (did === this.#backend.account())
					this.#backend.notify('Could not uninstall. Try again.');
				return false;
			}
			const [latest] = installedTiles(mine);
			// Undone for the account it was uninstalled from, whichever is signed in by then.
			this.#backend.notify('Uninstalled', {
				label: 'Undo',
				run: () => void this.restore(latest, did)
			});
			return true;
		});
	}

	/**
	 * Puts an uninstalled tile back as it was: the same record, under the same key, in the
	 * repository of `owner`, the account it was uninstalled from. Nothing is written when
	 * another account is signed in by now, or none.
	 */
	restore(install: TileInstall, owner: string): Promise<boolean> {
		const { uri, cid } = install.tile;
		if (owner !== this.#backend.account()) return Promise.resolve(false);
		return this.#once(uri, async (did, turn) => {
			if (did !== owner || !this.#mine) return false;
			if (this.installed(uri)) return true;
			return this.#write(did, turn, { ...install, rkey: '' }, async () => {
				// A record something else wrote without a CID gets the tile's as it stands now.
				const tile = parseTilePointer(uri);
				const subject = cid ?? (tile && (await this.#backend.current(tile)));
				if (!subject) throw new Gone();
				await this.#backend.create(
					did,
					installRecord({ uri }, subject, install.createdAt),
					install.rkey
				);
				return { ...install, tile: { uri, cid: subject } };
			});
		});
	}
}

class Gone extends Error {
	constructor() {
		super('This mini-app no longer exists.');
	}
}
