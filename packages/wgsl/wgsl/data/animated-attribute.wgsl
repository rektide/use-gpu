@infer type T;

@link fn getFrom(i: u32) -> @infer(T) T;
@link fn getTo(i: u32) -> @infer(T) T;
@link fn getFraction(i: u32) -> f32;

@export fn getAnimatedAttribute(i: u32) -> T {
  let f = getFrom(i);
  let t = getTo(i);
  let fraction = getFraction(i);
  return mix(f, t, smoothstep(0.0, 1.0, fraction));
};
