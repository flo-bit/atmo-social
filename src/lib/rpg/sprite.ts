import { resolveDid } from '../api.js';
import { pdsOf } from '../pages/data.js';

/** An account's rpg.actor character: a sheet of frames, one row per direction. */
export type Sprite = {
	src: string;
	frameWidth: number;
	frameHeight: number;
	columns: number;
	rows: number;
};

type SpriteRecord = {
	spriteSheet?: { ref?: { $link?: string } };
	frameWidth?: number;
	frameHeight?: number;
	columns?: number;
	rows?: number;
};

const kept = new Map<string, Promise<Sprite | null>>();

async function read(actor: string): Promise<Sprite | null> {
	const did = await resolveDid(actor);
	const pds = await pdsOf(did);
	const search = new URLSearchParams({ repo: did, collection: 'actor.rpg.sprite', rkey: 'self' });
	const response = await fetch(`${pds}/xrpc/com.atproto.repo.getRecord?${search}`);
	if (!response.ok) return null;
	const { value } = (await response.json()) as { value?: SpriteRecord };
	const cid = value?.spriteSheet?.ref?.$link;
	const { frameWidth, frameHeight, columns, rows } = value ?? {};
	if (!cid || !frameWidth || !frameHeight || !columns || !rows || rows < 4) return null;
	return {
		src: `${pds}/xrpc/com.atproto.sync.getBlob?${new URLSearchParams({ did, cid })}`,
		frameWidth,
		frameHeight,
		columns,
		rows
	};
}

/** The character of an account, or null when it has none. Kept for the session. */
export function spriteOf(actor: string): Promise<Sprite | null> {
	let hit = kept.get(actor);
	if (!hit) {
		hit = read(actor).catch(() => null);
		kept.set(actor, hit);
	}
	return hit;
}
