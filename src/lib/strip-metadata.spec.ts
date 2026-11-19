import { describe, expect, it } from 'vitest';
import { stripJpeg, stripPng, stripVideo, stripWebp } from './strip-metadata.js';

const text = (value: string) => [...value].map((char) => char.charCodeAt(0));
const u32 = (value: number) => [value >>> 24, (value >> 16) & 255, (value >> 8) & 255, value & 255];
const u32le = (value: number) => u32(value).reverse();
const includes = (bytes: Uint8Array, value: string) =>
	String.fromCharCode(...bytes).includes(value);

/** A little-endian TIFF block with one entry: the orientation. */
const tiff = (orientation: number) => [
	...text('II'),
	42,
	0,
	...u32le(8),
	1,
	0,
	0x12,
	0x01,
	3,
	0,
	...u32le(1),
	orientation,
	0,
	0,
	0
];
const segment = (marker: number, body: number[]) => [
	0xff,
	marker,
	(body.length + 2) >> 8,
	(body.length + 2) & 255,
	...body
];

describe('stripJpeg', () => {
	const jpeg = (orientation: number) =>
		new Uint8Array([
			0xff,
			0xd8,
			...segment(0xe0, text('JFIF\0')),
			...segment(0xe1, [...text('Exif\0\0'), ...tiff(orientation), ...text('GPS-SECRET')]),
			...segment(0xe1, text('http://ns.adobe.com/xap/1.0/\0XMP-SECRET')),
			...segment(0xe2, text('ICC_PROFILE\0profile')),
			...segment(0xed, text('Photoshop 3.0\0IPTC-SECRET')),
			...segment(0xfe, text('COMMENT-SECRET')),
			...segment(0xdb, [1, 2, 3]),
			0xff,
			0xda,
			0,
			2,
			9,
			9,
			0xff,
			0xd9
		]);
	it('drops EXIF, XMP, IPTC and comments, and keeps what draws the picture', () => {
		const out = stripJpeg(jpeg(1))!;
		expect(includes(out.bytes, 'SECRET')).toBe(false);
		expect(includes(out.bytes, 'JFIF')).toBe(true);
		expect(includes(out.bytes, 'ICC_PROFILE')).toBe(true);
		expect([...out.bytes.slice(-6)]).toEqual([0, 2, 9, 9, 0xff, 0xd9]);
		expect(out.orientation).toBe(1);
	});
	it('reports the rotation the removed EXIF asked for', () => {
		expect(stripJpeg(jpeg(6))!.orientation).toBe(6);
	});
	it('leaves alone what is not a complete JPEG', () => {
		expect(stripJpeg(new Uint8Array([1, 2, 3]))).toBeUndefined();
		expect(stripJpeg(jpeg(1).slice(0, 40))).toBeUndefined();
	});
});

describe('stripPng', () => {
	const chunk = (type: string, body: number[]) => [
		...u32(body.length),
		...text(type),
		...body,
		0,
		0,
		0,
		0
	];
	it('drops EXIF, text and time chunks', () => {
		const png = new Uint8Array([
			0x89,
			...text('PNG\r\n\x1a\n'),
			...chunk('IHDR', [1, 2, 3]),
			...chunk('eXIf', [...tiff(8), ...text('GPS-SECRET')]),
			...chunk('tEXt', text('Comment\0TEXT-SECRET')),
			...chunk('iCCP', text('profile')),
			...chunk('IDAT', [7, 7]),
			...chunk('IEND', [])
		]);
		const out = stripPng(png)!;
		expect(includes(out.bytes, 'SECRET')).toBe(false);
		for (const kept of ['IHDR', 'iCCP', 'IDAT', 'IEND'])
			expect(includes(out.bytes, kept)).toBe(true);
		expect(out.orientation).toBe(8);
	});
});

describe('stripWebp', () => {
	const chunk = (type: string, body: number[]) => [
		...text(type),
		...u32le(body.length),
		...body,
		...(body.length & 1 ? [0] : [])
	];
	it('drops EXIF and XMP chunks and says so in the header', () => {
		const body = [
			...chunk('VP8X', [0x2c, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
			...chunk('ICCP', text('profile')),
			...chunk('VP8 ', [1, 2, 3]),
			...chunk('EXIF', [...tiff(1), ...text('GPS-SECRET')]),
			...chunk('XMP ', text('XMP-SECRET'))
		];
		const webp = new Uint8Array([
			...text('RIFF'),
			...u32le(body.length + 4),
			...text('WEBP'),
			...body
		]);
		const out = stripWebp(webp)!;
		expect(includes(out.bytes, 'SECRET')).toBe(false);
		expect(includes(out.bytes, 'ICCP')).toBe(true);
		expect(new DataView(out.bytes.buffer).getUint32(4, true)).toBe(out.bytes.length - 8);
		// Only the color profile flag is left.
		expect(out.bytes[20]).toBe(0x20);
	});
});

describe('stripVideo', () => {
	const box = (type: string, body: number[]) => [...u32(body.length + 8), ...text(type), ...body];
	it('blanks descriptive boxes without moving anything', async () => {
		const bytes = new Uint8Array([
			...box('ftyp', text('isom')),
			...box('moov', [
				...box('mvhd', [1, 2, 3, 4]),
				...box('udta', text('LOCATION-SECRET')),
				...box('trak', [...box('tkhd', [5, 6]), ...box('meta', text('DEVICE-SECRET'))])
			]),
			...box('mdat', text('frames'))
		]);
		const out = new Uint8Array(await (await stripVideo(new Blob([bytes]))).arrayBuffer());
		expect(out.length).toBe(bytes.length);
		expect(includes(out, 'SECRET')).toBe(false);
		for (const kept of ['mvhd', 'tkhd', 'frames']) expect(includes(out, kept)).toBe(true);
		expect(includes(out, 'udta')).toBe(false);
	});
	it('returns the same file when there is nothing to remove', async () => {
		const file = new Blob([
			new Uint8Array([...box('ftyp', text('isom')), ...box('moov', box('mvhd', [1]))])
		]);
		expect(await stripVideo(file)).toBe(file);
	});
});
