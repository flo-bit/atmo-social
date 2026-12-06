# 3D photos

Off until chosen under **Settings → Content and media → 3D photos**: **Off**, **Button** or
**Automatic** (stored on this device; the earlier on/off setting reads as Button). With
**Button**, photos in posts have a small **3D** button in their bottom-right corner (on hover or
focus with a mouse, always on a touch screen; the ALT badge keeps the left corner), and the photo
viewer has one beside the position. Pressing it turns that photo into a fake-3D view in place,
using antfu's [img-auto-parallax](https://github.com/antfu/img-auto-parallax) (MIT; the Depth
Anything V2 Small model is Apache-2.0): the depth is estimated on the device with WebGPU, and the
photo moves with the pointer, or on a phone with its tilt (in posts, with scrolling until tilt
readings arrive). iOS asks before sharing tilt; the 3D button's own tap asks. A photo stays in 3D
in the viewer and back in its post; pressing again shows it flat.

With **Automatic**, photos turn 3D by themselves once they have been at least half in view for
0.4 s (photos scrolled past start nothing): the three nearest the middle of the window, the
viewer's photo first; the others stay flat. The button is then pressed, and turns that photo
off (and back on) for the session, wherever it appears again. The first tap on a photo asks iOS
for tilt. With reduced motion, or Save-Data, Automatic acts as Button: a photo moving that
nobody asked to move, or 25 MB nobody asked for, is what those settings are there to stop.

- **Nothing loads until the first photo turns 3D**: not the library (about 100 KB compressed, in its
  own chunks), not ONNX Runtime's WebAssembly (29 MB, 6 MB compressed, from jsDelivr at the
  installed version and checked against the installed copy's hash, as Cloudflare serves no
  static file over 25 MiB; its script is served with the app), not the depth model
  (19 MB, served with the app, left out of the service worker's cache). GPUs without
  `shader-f16` get the library's other build of the model (27 MB) from Hugging Face instead. Readers who never
  switch it on carry only the setting and the hidden button.
- **At most three photos are in 3D at once**; with Button, turning on a fourth turns off the
  oldest. A photo
  out of view lets go of the GPU after a second and draws again from its kept depth map when it
  returns; a photo in a post follows nothing while the viewer is open over it.
- **Reduced motion**: the pointer only (no scrolling or tilt), with half the depth and slower
  easing.
- **Without WebGPU** (Firefox on macOS, older browsers, a page not on HTTPS) the buttons are not
  shown, or go away after the first press finds no GPU, with a short note. In Automatic they go
  away without a note, and a runtime or model that fails to load stops Automatic until the page
  reloads.
- **Pixels**: the Bluesky CDN sends no CORS headers, so the photo is read through
  `/api/image` on this origin (`src/worker/image.ts`), which passes only post photos
  (`feed_thumbnail` and `feed_fullsize` on `cdn.bsky.app`) and is cached for a week.

The code is in `src/lib/parallax/`. Kit's `PhotoLightbox` takes it through two optional
snippets, `photo` and `actions`.
