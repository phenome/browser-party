// The one style everything is built in, the same as on the cards: chunky rounded toys of light wood and painted plastic,
// in warm light on deep navy.
import {
  BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, Mesh, MeshLambertMaterial, MeshStandardMaterial, Object3D, PerspectiveCamera,
  MeshStandardNodeMaterial, Scene, SRGBColorSpace, type ColorRepresentation, type Material, type Texture,
} from "three/webgpu";
import { positionLocal, sin, vertexColor } from "three/tsl";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export const NIGHT = "#062360";
export const PAINT = {
  wood: "#f2c48f", oak: "#c98747", bark: "#8d5a35", cream: "#fff0d8", pink: "#f0237f", cyan: "#1fb6dd", lime: "#a9d420",
  bulb: "#ffd76a", rock: "#d98a62", clay: "#c4744e", steel: "#8f8a88", slate: "#3b4358", glass: "#1c4a63", navy: "#12357c", ink: "#141d45",
} as const;

/** What a team moves while nobody holds it, and other things that nobody has reached yet. */
export const FREE = "#d7def5";

export const upTo1 = (n: number) => Math.max(0, Math.min(1, n));

/** One material for every painted part, so that a whole toy is one draw call. */
const painted = new MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });

/** Light wood with its grain, which runs along x. */
const wooden = new MeshStandardNodeMaterial({ roughness: 0.7 });
{
  const { x, y, z } = positionLocal, across = z.mul(4.2).add(y.mul(3)).add(sin(x.mul(0.55).add(z.mul(0.4))).mul(1.1));
  const grain = sin(across).mul(sin(across.mul(2.7).add(x.mul(0.35)))).mul(0.07).add(1);
  wooden.colorNode = vertexColor().rgb.mul(grain);
}
export const WOODEN: Material = wooden;

/** Collects painted shapes into one mesh. */
export class Toy {
  readonly #parts: BufferGeometry[] = [];

  /** Adds a shape at a place, turned by angles in radians. */
  add(shape: BufferGeometry, paint: ColorRepresentation, at: readonly [number, number, number] = [0, 0, 0], turn: readonly [number, number, number] = [0, 0, 0]): this {
    const part = shape.index ? shape.toNonIndexed() : shape.clone();
    for (const name of Object.keys(part.attributes)) if (name !== "position" && name !== "normal") part.deleteAttribute(name);
    const place = new Object3D();
    place.position.set(...at);
    place.rotation.set(...turn);
    place.updateMatrix();
    part.applyMatrix4(place.matrix);
    const color = new Color(paint), count = part.getAttribute("position").count;
    part.setAttribute("color", new Float32BufferAttribute(Array.from({ length: count }, () => color.toArray()).flat(), 3));
    part.clearGroups();
    this.#parts.push(part);
    return this;
  }
  /** A block with round edges. */
  block(width: number, height: number, depth: number, paint: ColorRepresentation, at?: readonly [number, number, number], round = 0.12): this {
    return this.add(blockShape(width, height, depth, round), paint, at);
  }

  mesh({ casts = true, receives = true, material = painted as Material } = {}): Mesh {
    const mesh = new Mesh(mergeGeometries(this.#parts), material);
    mesh.castShadow = casts;
    mesh.receiveShadow = receives;
    return mesh;
  }
}

export const blockShape = (width: number, height: number, depth: number, round = 0.12) =>
  new RoundedBoxGeometry(width, height, depth, 3, Math.min(round, width / 2, height / 2, depth / 2));

/** A material in a color that changes, like a player's. */
export const glossy = (color: ColorRepresentation, glow = 0) =>
  new MeshStandardMaterial({ color, roughness: 0.5, emissive: color, emissiveIntensity: glow });

/** Paints a material that `glossy` made, brighter when `glow` is higher. */
export function paint(material: MeshStandardMaterial, color: ColorRepresentation, glow: number): void {
  material.color.set(color);
  material.emissive.set(color);
  material.emissiveIntensity = glow;
}

/** The lime arrow over a place to go to. It points down. */
export function beacon(wide: number, high: number): Mesh {
  return new Mesh(new ConeGeometry(wide, high, 4).rotateX(Math.PI), glossy(PAINT.lime, 0.6));
}

/** The round navy floor far under a board, `y` high in its middle. */
export function floor(radius: number, y: number): Mesh {
  const mesh = new Mesh(new CylinderGeometry(radius, radius, 0.4, 48), new MeshLambertMaterial({ color: "#07276e" }));
  mesh.position.y = y;
  mesh.receiveShadow = true;
  return mesh;
}

/** A picture that the page draws by itself. */
export function drawn(width: number, height: number, draw: (on: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** Takes what was built for the last map off the scene and frees it. The materials stay, since others use them. */
export function clearAway(group: Group): void {
  group.traverse(one => { if (one instanceof Mesh) one.geometry.dispose(); });
  group.clear();
}

/** The screen's part that a game may use, in pixels from each side. */
export interface Insets { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** A scene with the usual light, and without a background, which stage.ts gives it. `reach` is how far from `sun`'s target shadows go. */
export function litScene(reach: number, from: readonly [number, number, number], detail = 1024): { scene: Scene; camera: PerspectiveCamera; sun: DirectionalLight } {
  const scene = new Scene();
  scene.add(new HemisphereLight("#cfdcff", "#4a3c78", 1.5));
  const sun = new DirectionalLight("#ffe0b5", 3);
  sun.position.set(...from);
  sun.castShadow = true;
  sun.shadow.mapSize.set(detail, detail);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.5, far: Math.hypot(...from) + reach * 2 });
  sun.shadow.radius = 2;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  return { scene, camera: new PerspectiveCamera(32, 1, 0.5, 200), sun };
}

/**
 * Places the camera so that something `width` by `height` fits in the part of the screen between the insets, seen from
 * `direction`. The screen is `screenWidth` by `screenHeight` pixels.
 */
export function aim(camera: PerspectiveCamera, at: readonly [number, number, number], direction: readonly [number, number, number],
  width: number, height: number, screenWidth: number, screenHeight: number, insets: Insets): void {
  const wide = Math.max(40, screenWidth - insets.left - insets.right), tall = Math.max(40, screenHeight - insets.top - insets.bottom);
  camera.aspect = wide / tall;
  const slope = Math.tan(camera.fov * Math.PI / 360);
  const far = Math.max(height / 2 / slope, width / 2 / slope / camera.aspect), length = Math.hypot(...direction);
  camera.position.set(at[0] + direction[0] / length * far, at[1] + direction[1] / length * far, at[2] + direction[2] / length * far);
  camera.lookAt(at[0], at[1], at[2]);
  camera.setViewOffset(wide, tall, -insets.left, -insets.top, screenWidth, screenHeight);
}

/** Pieces that fly apart and fall, for a bang or a celebration. */
export class Confetti extends Group {
  readonly #pieces: { mesh: Mesh; vx: number; vy: number; vz: number; spin: number }[] = [];
  #left = 0;

  constructor(readonly size: number, readonly gravity: number) {
    super();
    const shape = blockShape(size, size, size * 0.4, size * 0.15);
    for (const color of [PAINT.pink, PAINT.cyan, PAINT.lime, PAINT.wood, PAINT.bulb, PAINT.cream]) {
      const material = glossy(color, 0.35);
      for (let i = 0; i < 4; i++) {
        const mesh = new Mesh(shape, material);
        this.#pieces.push({ mesh, vx: 0, vy: 0, vz: 0, spin: 0 });
        this.add(mesh);
      }
    }
    this.visible = false;
  }
  burst(x: number, y: number, z: number, speed: number): void {
    this.position.set(x, y, z);
    this.#left = 1.6;
    for (const piece of this.#pieces) {
      const angle = Math.random() * Math.PI * 2, out = speed * (0.4 + Math.random() * 0.6);
      piece.mesh.position.set(0, 0, 0);
      Object.assign(piece, { vx: Math.cos(angle) * out, vy: Math.sin(angle) * out + speed * 0.6, vz: (Math.random() - 0.3) * out, spin: Math.random() * 12 - 6 });
    }
  }
  move(seconds: number): void {
    this.#left -= seconds;
    this.visible = this.#left > 0;
    if (!this.visible) return;
    for (const piece of this.#pieces) {
      piece.vy -= this.gravity * seconds;
      const { position, rotation, scale } = piece.mesh;
      position.set(position.x + piece.vx * seconds, position.y + piece.vy * seconds, position.z + piece.vz * seconds);
      rotation.set(rotation.x + piece.spin * seconds, rotation.y + piece.spin * seconds, 0);
      scale.setScalar(Math.min(1, this.#left * 2));
    }
  }
}
