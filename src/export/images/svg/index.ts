import { loadDocumentFonts } from "../../../fonts/index.js";
import { buildScene, type SvgScene } from "./scene.js";

export type { SvgScene } from "./scene.js";
export { rasterize } from "./raster.js";

const cache = new WeakMap<Uint8Array, Promise<SvgScene>>();

/** Reads an SVG file. Rejects when it is damaged; what it cannot draw is listed in `unsupported`. */
export function loadSvg(data: Uint8Array): Promise<SvgScene> {
  let scene = cache.get(data);
  if (!scene) {
    // Text becomes outlines, which needs the font bytes.
    scene = loadDocumentFonts().then(() => buildScene(data));
    scene.catch(() => {});
    cache.set(data, scene);
  }
  return scene;
}
