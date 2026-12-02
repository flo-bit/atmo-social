import { createTileHost } from '@atmo-dev/kit/tiles';
import { TILE_LOAD_DOMAIN, TILE_MAX_RUNNING, running } from './index.js';

/** One loader and one count of running mini-apps for the whole app. */
export const tileHost = createTileHost({
	loadDomain: TILE_LOAD_DOMAIN,
	maxRunning: TILE_MAX_RUNNING
});
running.stop = () => void tileHost.stopAll();
running.dirty = () => tileHost.historyDirty;
running.unwind = () => tileHost.stopAll({ unwind: true });
