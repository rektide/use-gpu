@link fn getScissorParams() -> vec4<f32>;
@link fn getScissorBias() -> f32;

@export fn getScissorPlane(value: vec4<f32>) -> vec4<f32> {

  let plane = getScissorParams();
  let bias = getScissorBias();

  let normal = plane.xyz;
  let offset = plane.w + bias;
  
  return vec4<f32>(1e5, 1e5, 1e5, dot(normal, value.xyz) + offset);
};
