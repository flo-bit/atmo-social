/**
 * Removes what a picture or video records about where and how it was made (EXIF with GPS
 * position, camera and time; XMP; comments) before it is uploaded. The uploaded original
 * stays on the account's PDS, where anyone can fetch it. Works on the file's bytes without
 * decoding, so no quality is lost.
 */

const ascii = (bytes: Uint8Array, at: number, length: number) =>
	String.fromCharCode(...bytes.subarray(at, at + length));

function join(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
	const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
	let offset = 0;
	for (const part of parts) {
		out.set(part, offset);
		offset += part.length;
	}
	return out;
}

/** The rotation an EXIF block asks for (1 is none); 1 when it cannot be read. */
function orientationOf(exif: Uint8Array): number {
	// Optionally "Exif\0\0", then a TIFF header: byte order, 42, offset of the first directory.
	const start = ascii(exif, 0, 4) === 'Exif' ? 6 : 0;
	if (exif.length < start + 8) return 1;
	const tiff = new DataView(exif.buffer, exif.byteOffset + start, exif.length - start);
	const order = ascii(exif, start, 2);
	if (order !== 'II' && order !== 'MM') return 1;
	const little = order === 'II';
	const directory = tiff.getUint32(4, little);
	if (directory + 2 > tiff.byteLength) return 1;
	const count = tiff.getUint16(directory, little);
	for (let index = 0; index < count; index++) {
		const entry = directory + 2 + index * 12;
		if (entry + 12 > tiff.byteLength) return 1;
		if (tiff.getUint16(entry, little) === 0x0112) return tiff.getUint16(entry + 8, little) || 1;
	}
	return 1;
}

type Stripped = { bytes: Uint8Array<ArrayBuffer>; orientation: number };

/**
 * A JPEG without its EXIF, XMP, Photoshop/IPTC and comment segments. The color profile and
 * everything needed to draw it stay. Undefined when the file is not laid out as expected.
 */
export function stripJpeg(bytes: Uint8Array): Stripped | undefined {
	if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return;
	const kept = [bytes.subarray(0, 2)];
	let orientation = 1;
	let at = 2;
	while (at < bytes.length) {
		if (bytes[at] !== 0xff) return;
		const marker = bytes[at + 1];
		if (marker === 0xff) {
			at++; // padding
			continue;
		}
		// Image data runs to the end of the file.
		if (marker === 0xda) {
			kept.push(bytes.subarray(at));
			return { bytes: join(kept), orientation };
		}
		// Markers without a length.
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			kept.push(bytes.subarray(at, at + 2));
			at += 2;
			continue;
		}
		if (at + 4 > bytes.length) return;
		const end = at + 2 + ((bytes[at + 2] << 8) | bytes[at + 3]);
		if (end > bytes.length) return;
		const segment = bytes.subarray(at, end);
		// APP1 holds EXIF and XMP, APP13 Photoshop/IPTC, 0xFE comments.
		if (marker === 0xe1) {
			const found = orientationOf(segment.subarray(4));
			if (found !== 1) orientation = found;
		} else if (marker !== 0xed && marker !== 0xfe) kept.push(segment);
		at = end;
	}
	// No image data was found.
	return;
}

const PNG_NOTES = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);

/** A PNG without its EXIF, text and time chunks. */
export function stripPng(bytes: Uint8Array): Stripped | undefined {
	if (bytes[0] !== 0x89 || ascii(bytes, 1, 3) !== 'PNG') return;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const kept = [bytes.subarray(0, 8)];
	let orientation = 1;
	let at = 8;
	while (at < bytes.length) {
		if (at + 12 > bytes.length) return;
		const end = at + 12 + view.getUint32(at);
		if (end > bytes.length) return;
		const type = ascii(bytes, at + 4, 4);
		if (type === 'eXIf') orientation = orientationOf(bytes.subarray(at + 8, end - 4));
		if (!PNG_NOTES.has(type)) kept.push(bytes.subarray(at, end));
		at = end;
		if (type === 'IEND') return { bytes: join(kept), orientation };
	}
	return;
}

/** A WebP without its EXIF and XMP chunks. */
export function stripWebp(bytes: Uint8Array): Stripped | undefined {
	if (ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WEBP') return;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const kept: Uint8Array[] = [bytes.slice(0, 12)];
	let orientation = 1;
	let at = 12;
	while (at + 8 <= bytes.length) {
		const type = ascii(bytes, at, 4);
		// Chunks are padded to an even length.
		const size = view.getUint32(at + 4, true);
		const end = at + 8 + size + (size & 1);
		if (end > bytes.length + 1) return;
		if (type === 'EXIF') orientation = orientationOf(bytes.subarray(at + 8, at + 8 + size));
		else if (type === 'VP8X') {
			// The header says which optional chunks follow; EXIF (0x08) and XMP (0x04) no longer do.
			const header = bytes.slice(at, end);
			header[8] &= ~0x0c;
			kept.push(header);
		} else if (type !== 'XMP ') kept.push(bytes.subarray(at, end));
		at = end;
	}
	const out = join(kept);
	new DataView(out.buffer).setUint32(4, out.length - 8, true);
	return { bytes: out, orientation };
}

/**
 * A picture without its metadata, and the rotation that metadata asked for. A rotation other
 * than 1 means the picture relied on it and has to be redrawn instead. Undefined for formats
 * this does not read.
 */
export async function stripImage(
	file: Blob
): Promise<{ blob: Blob; orientation: number } | undefined> {
	const bytes = new Uint8Array(await file.arrayBuffer());
	const stripped = stripJpeg(bytes) ?? stripPng(bytes) ?? stripWebp(bytes);
	if (!stripped) return;
	return {
		blob: new Blob([stripped.bytes], { type: file.type }),
		orientation: stripped.orientation
	};
}

/** Boxes that describe the video (location, time, device) rather than hold it. */
const VIDEO_NOTES = new Set(['udta', 'meta']);
const VIDEO_HOLDERS = new Set(['moov', 'trak']);

/**
 * Turn a video's descriptive boxes into `free` boxes of the same size, which players skip.
 * Nothing after them moves, so the offsets the video keeps to its own frames stay valid.
 */
function blankBoxes(bytes: Uint8Array, start: number, end: number): boolean {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	let found = false;
	let at = start;
	while (at + 8 <= end) {
		let size = view.getUint32(at);
		let header = 8;
		if (size === 1) {
			if (at + 16 > end) break;
			size = Number(view.getBigUint64(at + 8));
			header = 16;
		} else if (size === 0) size = end - at;
		if (size < header || at + size > end) break;
		const type = ascii(bytes, at + 4, 4);
		if (VIDEO_NOTES.has(type)) {
			bytes.set([0x66, 0x72, 0x65, 0x65], at + 4); // "free"
			bytes.fill(0, at + header, at + size);
			found = true;
		} else if (VIDEO_HOLDERS.has(type)) {
			found = blankBoxes(bytes, at + header, at + size) || found;
		}
		at += size;
	}
	return found;
}

/**
 * An MP4 or QuickTime video with its descriptive boxes blanked. Only the index is read and
 * changed; the frames are passed through. Returns the file itself when there is nothing to
 * remove or it is not laid out as expected.
 */
export async function stripVideo(file: Blob): Promise<Blob> {
	let at = 0;
	while (at + 8 <= file.size) {
		const head = new DataView(await file.slice(at, at + 16).arrayBuffer());
		let size = head.getUint32(0);
		let header = 8;
		if (size === 1 && head.byteLength >= 16) {
			size = Number(head.getBigUint64(8));
			header = 16;
		} else if (size === 0) size = file.size - at;
		if (size < header || at + size > file.size) return file;
		const type = String.fromCharCode(
			head.getUint8(4),
			head.getUint8(5),
			head.getUint8(6),
			head.getUint8(7)
		);
		if (type === 'moov') {
			const moov = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
			if (!blankBoxes(moov, header, moov.length)) return file;
			return new Blob([file.slice(0, at), moov, file.slice(at + size)], { type: file.type });
		}
		at += size;
	}
	return file;
}
