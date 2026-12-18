export function calculatePlayfieldSize({
  contentWidth,
  contentHeight,
  frameWidth = 0,
  frameHeight = 0,
  gridWidth,
  gridHeight,
  scale = 1,
}) {
  const availableWidth = Math.max(0, contentWidth - frameWidth);
  const availableHeight = Math.max(0, contentHeight - frameHeight);

  if (availableWidth <= 0 || availableHeight <= 0 || gridWidth <= 0 || gridHeight <= 0) {
    return { width: 0, height: 0, scale: 0 };
  }

  const fitScale = Math.min(availableWidth / gridWidth, availableHeight / gridHeight);
  const outputScale = Math.max(0, fitScale * scale);
  if (outputScale === 0 || gridWidth * outputScale < 1 || gridHeight * outputScale < 1) {
    return { width: 0, height: 0, scale: 0 };
  }

  return {
    width: Math.floor(gridWidth * outputScale),
    height: Math.floor(gridHeight * outputScale),
    scale: outputScale,
  };
}
