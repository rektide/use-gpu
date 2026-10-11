export const getScaling = (m: mat3) => {
  return (Math.hypot(m[0], m[1]) + Math.hypot(m[3], m[4])) / 2;
};
