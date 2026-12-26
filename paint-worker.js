/* Words of Life — paints backgrounds away from the main thread, so swiping never waits for a picture (app.js: painters). */
importScripts("painter.js");
onmessage = e => {
  const { id, seed, scene, w, h, paper } = e.data;
  try {
    const cv = new OffscreenCanvas(w, h);
    let lum = .4;
    if (paper) paintPaper(cv, seed); else lum = paint(cv, seed, scene);
    const bmp = cv.transferToImageBitmap();
    postMessage({ id, lum, bmp }, [bmp]);
  } catch (err) { postMessage({ id, fail: String(err) }); }
};
