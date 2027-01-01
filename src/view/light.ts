// A beam of light and what it does where it lands. All of it is a few flat pictures added to what is behind them, which a
// phone draws easily, and nothing is done to the finished picture.
import {
  AdditiveBlending, CanvasTexture, Color, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3,
  type Camera, type ColorRepresentation, type Texture,
} from "three/webgpu";

type Draw = CanvasRenderingContext2D;
function drawn(width: number, height: number, draw: (on: Draw) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
const fill = (on: Draw, by: CanvasGradient, stops: readonly (readonly [number, number])[]) => {
  for (const [at, strength] of stops) by.addColorStop(at, `rgba(255,255,255,${strength})`);
  on.fillStyle = by;
  on.fillRect(0, 0, on.canvas.width, on.canvas.height);
};
const SOFT = [[0, 1], [0.25, 0.55], [0.55, 0.16], [1, 0]] as const;
/** Bright in the middle and soft to both sides. */
const strip = drawn(4, 64, on => fill(on, on.createLinearGradient(0, 0, 0, 64), [...SOFT.map(([at, strength]) => [0.5 - at / 2, strength] as const), ...SOFT.map(([at, strength]) => [0.5 + at / 2, strength] as const)]));
const dot = drawn(64, 64, on => fill(on, on.createRadialGradient(32, 32, 0, 32, 32, 32), SOFT));
/** A glow with long and short rays. */
const star = drawn(256, 256, on => {
  fill(on, on.createRadialGradient(128, 128, 0, 128, 128, 84), [[0, 1], [0.16, 0.85], [0.35, 0.3], [1, 0]]);
  on.translate(128, 128);
  for (let i = 0; i < 12; i++) {
    const long = i % 3 === 0 ? 126 : i % 3 === 1 ? 74 : 92, ray = on.createLinearGradient(0, 0, long, 0);
    ray.addColorStop(0, "rgba(255,255,255,0.9)");
    ray.addColorStop(1, "rgba(255,255,255,0)");
    on.fillStyle = ray;
    on.beginPath();
    on.moveTo(0, -5);
    on.lineTo(long, 0);
    on.lineTo(0, 5);
    on.fill();
    on.rotate(Math.PI / 6);
  }
});

const shining = (map: Texture, color: ColorRepresentation, through = false) =>
  new MeshBasicMaterial({ map, color, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: !through });
const FLAT = new PlaneGeometry(1, 1);

/** A flat picture that faces the viewer, or lies on the ground. */
export class Flare extends Mesh<PlaneGeometry, MeshBasicMaterial> {
  constructor(kind: "star" | "dot", color: ColorRepresentation, readonly lies = false) {
    super(FLAT, shining(kind === "star" ? star : dot, color, !lies));
    if (lies) this.rotation.x = -Math.PI / 2;
    this.renderOrder = 3;
  }
  /** `strength` goes from 0, which is nothing, to 1. */
  show(x: number, y: number, z: number, size: number, strength: number, camera: Camera, turn = 0): void {
    this.visible = strength > 0.005 && size > 0;
    this.material.opacity = Math.min(1, strength);
    this.position.set(x, y, z);
    this.scale.setScalar(Math.max(0.001, size));
    if (!this.lies) this.quaternion.copy(camera.quaternion).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), turn));
  }
}

const WARM = "#ffb43c", HOT = "#fff1c4";
const MOST_LEGS = 6, MOTES = 22, SPARKS = 26;

/** The beam, as high above the ground as `height`. */
export class Light extends Group {
  readonly #halos = shining(strip, WARM);
  readonly #cores = shining(strip, HOT);
  readonly #pools = shining(strip, "#7a5a10");
  readonly #legs = Array.from({ length: MOST_LEGS }, () => [this.#strip(this.#halos), this.#strip(this.#cores), this.#strip(this.#pools)] as const);
  readonly #flares = Array.from({ length: MOST_LEGS }, () => new Flare("star", "#ffd98a"));
  readonly #motes = new InstancedMesh(FLAT, shining(dot, HOT), MOTES);
  readonly #sparks = new InstancedMesh(FLAT, shining(dot, "#ffffff"), SPARKS);
  readonly #flying = Array.from({ length: SPARKS }, () => ({ at: new Vector3(), speed: new Vector3(), left: 0 }));
  #due = 0;
  #next = 0;

  constructor(readonly height: number) {
    super();
    for (const mesh of [this.#motes, this.#sparks]) {
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
    }
    for (let i = 0; i < SPARKS; i++) this.#sparks.setColorAt(i, new Color(WARM));
    this.add(...this.#legs.flat(), ...this.#flares, this.#motes, this.#sparks);
  }
  #strip(material: MeshBasicMaterial): Mesh {
    const mesh = new Mesh(FLAT, material);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  /**
   * Draws the light along these places, x and z of each, but no farther than `reach` units. Sparks of the color `spark` fly
   * where it ends, in a flash of that size. Answers where that is.
   */
  show(points: readonly number[], reach: number, spark: ColorRepresentation, flash: number, camera: Camera, now: number, seconds: number): { x: number; z: number } {
    const along = new Vector3(), side = new Vector3(), view = new Vector3(), middle = new Vector3(), matrix = new Matrix4();
    const places: Vector3[] = [];
    let left = reach;
    for (let i = 0; i * 2 < points.length; i++) {
      const place = new Vector3(points[i * 2]!, this.height, points[i * 2 + 1]!), before = places.at(-1);
      if (before) {
        const far = place.distanceTo(before);
        if (left <= 0) break;
        if (far > left) place.lerpVectors(before, place, left / far);
        left -= far;
      }
      places.push(place);
    }
    const shines = reach > 0 && places.length > 1, breath = 1 + Math.sin(now * 7) * 0.06;
    this.#legs.forEach((strips, i) => {
      const from = places[i], to = places[i + 1], there = shines && !!from && !!to;
      for (const mesh of strips) mesh.visible = there;
      if (!there) return;
      along.subVectors(to, from);
      middle.addVectors(from, to).multiplyScalar(0.5);
      view.subVectors(camera.position, middle).normalize();
      side.crossVectors(along, view).normalize();
      view.crossVectors(side, along).normalize();
      for (const [nth, wide] of [[0, 0.78 * breath], [1, 0.27]] as const) {
        strips[nth]!.matrix.makeBasis(along, side.clone().multiplyScalar(wide), view).setPosition(middle);
      }
      // What it lights on the ground under it.
      side.set(-along.z, 0, along.x).normalize();
      strips[2].matrix.makeBasis(along, side.multiplyScalar(1.9), new Vector3(0, 1, 0)).setPosition(middle.x, 0.04, middle.z);
    });
    const end = places.at(-1) ?? new Vector3();
    this.#flares.forEach((flare, i) => {
      const at = places[i + 1], last = at === end;
      flare.visible = false;
      if (shines && at) flare.show(at.x, at.y, at.z, (last ? flash : 1.7) * (1 + Math.sin(now * 11 + i * 2) * 0.07), last ? 1 : 0.8, camera, now * (i % 2 ? 0.35 : -0.35));
    });

    // Motes that run along it, so that it is seen where it comes from.
    const lengths = places.slice(1).map((place, i) => place.distanceTo(places[i]!)), long = lengths.reduce((sum, one) => sum + one, 0);
    this.#motes.visible = shines;
    for (let i = 0; i < MOTES && shines; i++) {
      let at = (i * 1.37 + now * 3.2) % Math.max(long, 1.37 * MOTES), leg = 0;
      const there = at < long;
      while (there && at > lengths[leg]! && leg < lengths.length - 1) at -= lengths[leg++]!;
      middle.lerpVectors(places[leg]!, places[leg + 1]!, there ? at / Math.max(0.001, lengths[leg]!) : 0);
      middle.y += Math.sin(i * 5 + now * 3) * 0.1;
      matrix.compose(middle, camera.quaternion, side.setScalar(there ? 0.24 : 0.0001));
      this.#motes.setMatrixAt(i, matrix);
    }
    this.#motes.instanceMatrix.needsUpdate = true;

    this.#due = shines && left > 0 ? this.#due + seconds * 34 : 0;
    const back = shines ? along.subVectors(places.at(-2)!, end).normalize() : along;
    for (; this.#due >= 1; this.#due--) {
      const one = this.#flying[this.#next]!;
      one.at.copy(end);
      one.speed.set(back.x * 2 + Math.random() * 4 - 2, 1 + Math.random() * 3.2, back.z * 2 + Math.random() * 4 - 2);
      one.left = 0.35 + Math.random() * 0.35;
      this.#sparks.setColorAt(this.#next, new Color(spark));
      this.#sparks.instanceColor!.needsUpdate = true;
      this.#next = (this.#next + 1) % SPARKS;
    }
    this.#flying.forEach((one, i) => {
      one.left -= seconds;
      one.speed.y -= 9 * seconds;
      one.at.addScaledVector(one.speed, seconds);
      if (one.at.y < 0.05) one.speed.y = Math.abs(one.speed.y) * 0.5;
      matrix.compose(one.at, camera.quaternion, side.setScalar(one.left > 0 ? Math.min(0.3, one.left * 0.8) : 0.0001));
      this.#sparks.setMatrixAt(i, matrix);
    });
    this.#sparks.instanceMatrix.needsUpdate = true;
    return end;
  }
}
