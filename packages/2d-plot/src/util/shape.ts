import { mat3 } from 'gl-matrix';

const {hypot} = Math;

export const getScaling = (m: mat3) => {
  return (hypot(m[0], m[1]) + hypot(m[3], m[4])) / 2;
};

export const highlightStroke = (context: CanvasRenderingContext2D, pixelRatio: number) => {
  context.lineWidth = 7 * pixelRatio;
  context.strokeStyle = '#000000';
  context.stroke();

  context.lineWidth = 4 * pixelRatio;
  context.strokeStyle = '#ffffff';
  context.stroke();
};

export const distanceToLine = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = x - ax;
  const dy = y - ay;

  const tx = bx - ax;
  const ty = by - ay;
  const tl = hypot(tx, ty);

  return (dy * tx - dx * ty) / tl;
};

export const projectOnLineRelative = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = x - ax;
  const dy = y - ay;

  const tx = bx - ax;
  const ty = by - ay;
  const tl = hypot(tx, ty);

  return (dx * tx + dy * ty) / (tl * tl);
};
