import { describe, expect, it } from 'vitest';
import { withFade } from './reveal.js';

/** The declarations a browser would read, by property; later ones win. */
const declarations = (css: string) =>
	Object.fromEntries(
		css
			.split(';')
			.map((part) => part.split(':').map((side) => side.trim()))
			.filter(([property, value]) => property && value !== undefined)
	);

describe('withFade', () => {
	it('keeps the last declaration of an unterminated transition and fades', () => {
		// The shape of Svelte's slide: its last declaration has no semicolon.
		const css = withFade('overflow: hidden;opacity: 1;height: 20px;min-height: 0', 0.4);
		expect(declarations(css)).toEqual({
			overflow: 'hidden',
			opacity: '0.4',
			height: '20px',
			'min-height': '0'
		});
	});

	it('works on terminated and empty CSS too', () => {
		expect(declarations(withFade('height: 1px;', 1))).toEqual({ height: '1px', opacity: '1' });
		expect(declarations(withFade('', 0))).toEqual({ opacity: '0' });
	});
});
