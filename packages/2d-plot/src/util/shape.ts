export const getScaling = (m: mat3) => {
  return (Math.hypot(m[0], m[1]) + Math.hypot(m[3], m[4])) / 2;
};

export const highlightStroke = (context: CanvasRenderingContext2D, pixelRatio: number) => {
  context.lineWidth = 7 * pixelRatio;
  context.strokeStyle = '#000000';
  context.stroke();

  context.lineWidth = 4 * pixelRatio;
  context.strokeStyle = '#ffffff';
  context.stroke();
};
