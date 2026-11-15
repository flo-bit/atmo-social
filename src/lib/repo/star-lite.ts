import { decode } from '@atcute/cbor';

// STAR-lite (v0): every record of a repository in one flat, ordered list.
//   [ magic | cid | len | commit ] [ len | key | len | record ] …
// https://tangled.org/microcosm.blue/star, v0-star/star-lite. The archive is read as it
// comes; its tree hash is not recomputed, so it is as trustworthy as where it came from.

export type ArchiveRecord = { rkey: string; value: Record<string, unknown> };

const MAGIC = [0x2a, 0x6c, 0x00];
const CID_LENGTH = 36;

/** One account's records, decoded a collection at a time, when asked for. */
export class Archive {
	readonly did?: string;
	readonly rev?: string;
	readonly count: number;
	#bytes: Uint8Array;
	/** Where each collection's records lie in the bytes: rkey, start and end of the record. */
	#index = new Map<string, [rkey: string, start: number, end: number][]>();
	#decoded = new Map<string, ArchiveRecord[]>();

	constructor(bytes: Uint8Array) {
		this.#bytes = bytes;
		if (MAGIC.some((byte, index) => bytes[index] !== byte))
			throw new Error('Not a STAR-lite archive');
		let at = MAGIC.length + CID_LENGTH;
		const varint = () => {
			let value = 0;
			for (let shift = 0; ; shift += 7) {
				if (at >= bytes.length || shift > 28) throw new Error('Damaged archive');
				const byte = bytes[at++];
				value |= (byte & 0x7f) << shift;
				if (!(byte & 0x80)) return value >>> 0;
			}
		};
		const commit = varint();
		if (commit > 4096) throw new Error('Damaged archive');
		if (commit) {
			const header = decode(bytes.subarray(at, at + commit)) as { did?: string; rev?: string };
			this.did = header.did;
			this.rev = header.rev;
		}
		at += commit;
		const text = new TextDecoder();
		let count = 0;
		while (at < bytes.length) {
			const keyLength = varint();
			const key = text.decode(bytes.subarray(at, at + keyLength));
			at += keyLength;
			const length = varint();
			if (at + length > bytes.length) throw new Error('Damaged archive');
			const slash = key.indexOf('/');
			const collection = key.slice(0, slash);
			let list = this.#index.get(collection);
			if (!list) this.#index.set(collection, (list = []));
			list.push([key.slice(slash + 1), at, at + length]);
			at += length;
			count++;
		}
		this.count = count;
	}

	/** The archive as it was downloaded, for keeping. */
	get bytes(): Uint8Array {
		return this.#bytes;
	}

	get collections(): string[] {
		return [...this.#index.keys()];
	}

	/** The records of one kind, in record-key order (oldest first for time-based keys). */
	records(collection: string): ArchiveRecord[] {
		let records = this.#decoded.get(collection);
		if (!records) {
			records = (this.#index.get(collection) ?? []).map(([rkey, start, end]) => ({
				rkey,
				value: decode(this.#bytes.subarray(start, end)) as Record<string, unknown>
			}));
			this.#decoded.set(collection, records);
		}
		return records;
	}
}
