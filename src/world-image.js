// Keep the game's world raster and the observer feed on the same sampling grid.
export function resizeWorld(renderer, width, height, displayScale = 1, blockout = false) {
  renderer.setPixelRatio(Math.min(displayScale, (blockout ? 600 : 432) / height));
  renderer.setSize(width, height);
  renderer.domElement.style.imageRendering = "auto";
}

export function drawWorld(context, source) {
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "medium";
  context.drawImage(source, 0, 0, context.canvas.width, context.canvas.height);
}
