/** Size on the page of images, in points. */

/** Tallest image in a table cell or a column: rows do not split across pages. */
const MAX_CELL_IMAGE_PT = 480;

/** Size of an image inside a table cell or a column, never deformed. */
export function cellImagePt(widthUm: number, heightUm: number, cellWidthPt: number): { wPt: number; hPt: number } {
  return pdfImageDisplayPt(widthUm, heightUm, Math.max(8, cellWidthPt - 8), MAX_CELL_IMAGE_PT);
}

/** Fit an image into the page content box without overflowing. */
export function pdfImageDisplayPt(
  widthUm: number,
  heightUm: number,
  maxWidthPt: number,
  maxHeightPt: number,
): { wPt: number; hPt: number } {
  const wUm = widthUm > 0 ? widthUm : 150000;
  const hUm = heightUm > 0 ? heightUm : 90000;
  let wPt = Math.max(8, (wUm / 25400) * 72);
  let hPt = Math.max(8, (hUm / 25400) * 72);
  if (wPt > maxWidthPt && wPt > 0) {
    hPt *= maxWidthPt / wPt;
    wPt = maxWidthPt;
  }
  if (hPt > maxHeightPt && hPt > 0) {
    wPt *= maxHeightPt / hPt;
    hPt = maxHeightPt;
  }
  return { wPt, hPt };
}
