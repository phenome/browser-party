import type { Quat, Vec3 } from "@purrnet/cheetah";
import { MAX_PLAYERS } from "../settings.ts";
import { camera, placed, type View } from "./matrix.ts";
import { buildMesh, VERTEX_FLOATS, type Range } from "./mesh.ts";
import shader from "./scene.wgsl?raw";

export interface Pose { readonly position: Vec3; readonly rotation: Quat }
export interface Ship extends Pose { readonly color: readonly [number, number, number] }
export interface Scene {
  readonly view: View;
  /** Missing until the match has built it. */
  readonly cube: Pose | undefined;
  readonly ships: readonly Ship[];
}

const SKY = { r: 0.035, g: 0.045, b: 0.075, a: 1 }; // SKY in scene.wgsl
const SAMPLES = 4;
const MAX_OBJECTS = 2 + MAX_PLAYERS;
const HEADER_FLOATS = 20, OBJECT_FLOATS = 20;
const PLAIN = [1, 1, 1, 0];
const SHIP_GLOW = 0.35; // keeps a player visible from their unlit side
const IDENTITY = placed({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });

/** Returns a function that draws one frame. */
export async function createRenderer(canvas: HTMLCanvasElement, device: GPUDevice): Promise<(scene: Scene) => void> {
  const mesh = buildMesh();
  const vertices = device.createBuffer({ size: mesh.vertices.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(vertices, 0, mesh.vertices);
  const frame = new Float32Array(HEADER_FLOATS + MAX_OBJECTS * OBJECT_FLOATS);
  const uniforms = device.createBuffer({ size: frame.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const context = canvas.getContext("webgpu");
  if (!context) throw new Error("The canvas gave no WebGPU context");
  const format = navigator.gpu.getPreferredCanvasFormat();
  const colorFormat: GPUTextureFormat = `${format as "bgra8unorm" | "rgba8unorm"}-srgb`; // the GPU then converts linear light to sRGB
  context.configure({ device, format, viewFormats: [colorFormat] });

  const module = device.createShaderModule({ code: `const OBJECTS = ${MAX_OBJECTS}u;\n${shader}` });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: {
      module,
      buffers: [{
        arrayStride: VERTEX_FLOATS * 4,
        attributes: [0, 1, 2].map(i => ({ shaderLocation: i, offset: i * 12, format: "float32x3" as const })),
      }],
    },
    fragment: { module, targets: [{ format: colorFormat }] },
    primitive: { cullMode: "back" },
    depthStencil: { format: "depth24plus", depthWriteEnabled: true, depthCompare: "less" },
    multisample: { count: SAMPLES },
  });
  const bindings = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniforms } }],
  });

  let color: GPUTexture | undefined, depth: GPUTexture | undefined;
  function targets(): { color: GPUTexture; depth: GPUTexture } {
    const limit = device.limits.maxTextureDimension2D;
    const fit = (size: number) => Math.min(limit, Math.max(1, Math.round(size * devicePixelRatio)));
    const width = fit(canvas.clientWidth), height = fit(canvas.clientHeight);
    if (color && depth && canvas.width === width && canvas.height === height) return { color, depth };
    canvas.width = width;
    canvas.height = height;
    color?.destroy();
    depth?.destroy();
    const target = (format: GPUTextureFormat) =>
      device.createTexture({ size: [width, height], format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    color = target(colorFormat);
    depth = target("depth24plus");
    return { color, depth };
  }

  return ({ view, cube, ships }) => {
    const { color, depth } = targets();
    frame.set(camera(view, canvas.width / canvas.height));
    frame.set([view.eye.x, view.eye.y, view.eye.z, 1], 16);
    const place = (index: number, model: number[], paint: readonly number[]) =>
      frame.set([...model, ...paint], HEADER_FLOATS + index * OBJECT_FLOATS);
    if (cube) place(0, placed(cube.position, cube.rotation), PLAIN);
    place(1, IDENTITY, PLAIN);
    ships.forEach((ship, i) => place(2 + i, placed(ship.position, ship.rotation), [...ship.color, SHIP_GLOW]));
    device.queue.writeBuffer(uniforms, 0, frame);

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: color.createView(),
        resolveTarget: context.getCurrentTexture().createView({ format: colorFormat }),
        clearValue: SKY, loadOp: "clear", storeOp: "discard",
      }],
      depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: "clear", depthStoreOp: "discard" },
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, bindings);
    pass.setVertexBuffer(0, vertices);
    // The instance number picks the object in the shader.
    const draw = ({ first, count }: Range, object: number, copies = 1) => pass.draw(count, copies, first, object);
    if (cube) draw(mesh.cube, 0);
    draw(mesh.floor, 1);
    if (ships.length) draw(mesh.ship, 2, ships.length);
    pass.end();
    device.queue.submit([encoder.finish()]);
  };
}
