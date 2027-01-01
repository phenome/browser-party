// Draws One Engine Each.
import {
  CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry,
} from "three/webgpu";
import { TEAM_COLORS } from "../seats.ts";
import { Course, REACH } from "../sim/course.ts";
import { FEET, type Ship } from "../sim/engines.ts";
import { aim, blockShape, clearAway, Confetti, glossy, litScene, NIGHT, NO_INSETS, paint, PAINT, Toy, type Insets } from "../view/toys.ts";
import type { Sight, View } from "./game.ts";
import { Rises } from "./rises.ts";

const FREE = "#d7def5";
const ROCK = 1.5;
const ROCKS = [PAINT.rock, PAINT.clay, "#cf7f57", "#e09a72"];
const STEEL = new MeshStandardMaterial({ color: PAINT.steel, roughness: 0.45 });

const BULBS = new MeshBasicMaterial({ vertexColors: true });

const padsOf = (course: Course) => Array.from({ length: course.pads.length / 2 }, (_, i) => ({ x: course.pads[i * 2]!, y: course.pads[i * 2 + 1]! }));

/** The obstacles as piles of rock with moss on top, exactly as large as what the ship hits. The first block is the ground. */
function rocks(course: Course): { pile: Group; swing: number; x: number }[] {
  const material = new MeshStandardMaterial({ roughness: 0.8 });
  return course.swings.slice(1).map((swing, nth) => {
    const i = (nth + 1) * 4, [left, bottom, right, top] = course.blocks.slice(i, i + 4) as [number, number, number, number];
    const across = Math.max(1, Math.round((right - left) / ROCK)), up = Math.max(1, Math.round((top - bottom) / ROCK));
    const width = (right - left) / across, height = (top - bottom) / up, pile = new Group();
    const mesh = new InstancedMesh(blockShape(1, 1, 1, 0.16), material, across * up);
    for (let x = 0; x < across; x++) for (let y = 0; y < up; y++) {
      const at = new Matrix4().makeScale(width, height, 2.2 + (x + y) % 2 * 0.25);
      at.setPosition(left + (x + 0.5) * width, bottom + (y + 0.5) * height, 0);
      mesh.setMatrixAt(x * up + y, at);
      mesh.setColorAt(x * up + y, new Color(ROCKS[(x * 2 + y * 3 + nth) % ROCKS.length]!));
    }
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    pile.add(mesh);
    if (!padsOf(course).some(({ x, y }) => x > left && x < right && y === top)) {
      pile.add(new Toy().block(right - left + 0.06, 0.32, 2.6, PAINT.lime, [(left + right) / 2, top - 0.15, 0], 0.14).mesh());
    }
    return { pile, swing, x: (left + right) / 2 };
  });
}

export class EnginesView implements View<Ship> {
  readonly #lit = litScene(12, [6, 14, 12]);
  readonly scene = this.#lit.scene;
  readonly camera = this.#lit.camera;
  readonly #ship = new Group();
  readonly #pods: { material: MeshStandardMaterial; flame: { mesh: Mesh; material: MeshBasicMaterial } }[] = [];
  readonly #confetti = new Confetti(0.32, 7);
  readonly #beacon: Mesh;
  readonly #lamp = glossy(PAINT.lime, 0.6);
  /** What belongs to this course, and which one it is. */
  readonly #map = new Group();
  #built = "";
  #course = new Course();
  #rocks: ReturnType<typeof rocks> = [];
  readonly #bangs = new Rises();
  readonly #landed = new Rises();
  #screen = { width: 1, height: 1, insets: NO_INSETS, card: false };
  #lookX = 2;
  #lookY = 2;

  constructor() {
    const ship = new Toy();
    const round = (width: number, height: number, depth: number) => new SphereGeometry(1, 28, 18).scale(width, height, depth);
    ship.add(round(0.5, 0.3, 0.5), PAINT.pink, [0, -0.24, 0]);
    ship.add(new CylinderGeometry(0.66, 0.6, 0.24, 28), PAINT.cream, [0, -0.08, 0]);
    ship.add(round(0.66, 0.16, 0.66), PAINT.cream, [0, 0.03, 0]);
    ship.add(round(0.54, 0.6, 0.54), PAINT.cream, [0, 0.16, 0]);
    ship.add(round(0.43, 0.3, 0.3), PAINT.glass, [0, 0.36, 0.32]);
    ship.block(0.86, 0.12, 0.3, PAINT.lime, [0, 0.13, 0.47], 0.06);
    ship.block(0.16, 0.36, 0.4, PAINT.lime, [0, 0.78, -0.08], 0.07);
    for (const side of [-1, 1]) {
      ship.block(0.2, 0.17, 0.12, PAINT.lime, [side * 0.36, -0.1, 0.56], 0.05);
      ship.block(0.4, 0.2, 0.24, PAINT.cream, [side * 0.62, 0.12, 0], 0.09);
      ship.block(0.12, 0.3, 0.16, PAINT.steel, [side * 0.4, -0.42, 0], 0.05);
      ship.block(0.4, 0.1, 0.4, PAINT.lime, [side * 0.42, -FEET + 0.05, 0], 0.05);
    }
    this.#ship.add(ship.mesh());
    for (const side of [-1, 1]) {
      const material = glossy(FREE), pod = new Mesh(new CapsuleGeometry(0.25, 0.26, 6, 20), material);
      pod.position.set(side * 0.82, 0.05, 0);
      pod.castShadow = true;
      const nozzle = new Mesh(new CylinderGeometry(0.17, 0.24, 0.2, 18), STEEL);
      nozzle.position.set(side * 0.82, -0.36, 0);
      this.#ship.add(pod, nozzle);
      const shape = new ConeGeometry(0.17, 1, 12);
      shape.rotateX(Math.PI);
      shape.translate(0, -0.5, 0);
      const fire = new MeshBasicMaterial(), flame = new Mesh(shape, fire);
      flame.position.set(side * 0.82, -0.46, 0);
      this.#ship.add(flame);
      this.#pods.push({ material, flame: { mesh: flame, material: fire } });
    }
    this.#beacon = new Mesh(new ConeGeometry(0.45, 0.7, 4), this.#lamp);
    this.#beacon.rotation.x = Math.PI;
    this.scene.add(this.#map, this.#ship, this.#confetti, this.#beacon);
  }

  /** Makes the same course as the match, and builds it if it isn't there yet. */
  #build(seed: number, level: number): void {
    const name = `${seed} ${level}`;
    if (name === this.#built) return;
    this.#built = name;
    const course = this.#course;
    course.build(seed, level);
    clearAway(this.#map);
    this.#lookX = this.#lookY = 2;

    const ground = new Toy(), long = course.lastX + 30, middle = course.lastX / 2;
    // Its top is inside the lighter one. With both tops at the same height, they flicker through each other.
    ground.block(long, 4, 9, PAINT.navy, [middle, -2.15, 0], 0.5);
    ground.block(long, 0.3, 9.3, "#1a459a", [middle, -0.15, 0], 0.15);
    padsOf(course).forEach(({ x, y }, i, all) => {
      const last = i === all.length - 1, wide = REACH + 0.3;
      ground.add(new CylinderGeometry(wide, wide + 0.12, 0.3, 40), PAINT.wood, [x, y - 0.13, 0]);
      ground.add(new CylinderGeometry(wide - 0.22, wide - 0.22, 0.05, 40), last ? PAINT.slate : PAINT.oak, [x, y + 0.01, 0]);
      for (let mark = 0; mark < 4; mark++) {
        const angle = (mark + 0.5) * Math.PI / 2;
        ground.add(blockShape(0.7, 0.05, 0.22, 0.02), last ? PAINT.lime : PAINT.wood, [x + Math.cos(angle) * 1.45, y + 0.03, Math.sin(angle) * 1.45], [0, Math.PI / 2 - angle, 0]);
      }
      if (last) this.#bulbs(x, y, wide - 0.08);
    });
    // Rocks, bushes and clouds, so that the height and the speed can be seen.
    const clouds = new Toy();
    for (let i = 0, x = -3; x < course.lastX + 4; i++, x += 6.8) {
      const z = -3 - i % 3 * 0.2, size = 1 + i % 2 * 0.3;
      ground.add(new CylinderGeometry(0.62 * size, 0.95 * size, 1.2 * size, 7), PAINT.clay, [x, 0.6 * size, z]);
      ground.add(new CylinderGeometry(0.42 * size, 0.62 * size, 0.9 * size, 7), PAINT.rock, [x, 1.6 * size, z]);
      ground.add(new CylinderGeometry(0.42 * size, 0.48 * size, 0.22 * size, 9), PAINT.lime, [x, 2.1 * size, z]);
      ground.add(new SphereGeometry(0.45 * size, 14, 10), PAINT.lime, [x + 1.3 * size, 0.2 * size, z + 0.4]);
      ground.add(new SphereGeometry(0.3 * size, 10, 8), PAINT.rock, [x - 1.25 * size, 0.12 * size, z + 0.3]);
      for (const [dx, dy, r] of [[-0.9, 0, 0.6], [0, 0.25, 0.85], [0.95, 0, 0.55]] as const) {
        clouds.add(new SphereGeometry(r * (0.8 + i % 3 * 0.15), 16, 12), "#2f57ad", [x + 3 + dx, 8.6 + i * 1.7 % 3 + dy, -4.5]);
      }
    }
    this.#rocks = rocks(course);
    this.#map.add(ground.mesh(), clouds.mesh({ casts: false, receives: false }), ...this.#rocks.map(({ pile }) => pile));
  }

  /** The lights around the last pad. */
  #bulbs(x: number, y: number, away: number): void {
    const bulbs = new Toy();
    for (let i = 0; i < 14; i++) {
      const angle = i / 14 * Math.PI * 2;
      bulbs.add(new SphereGeometry(0.17, 12, 8), PAINT.bulb, [x + Math.cos(angle) * away, y + 0.06, Math.sin(angle) * away]);
    }
    this.#map.add(bulbs.mesh({ casts: false, receives: false, material: BULBS }));
  }

  show({ round, pushes, now, seconds }: Sight<Ship>): void {
    this.#build(round?.seed ?? 7, round?.level ?? 1);
    for (const { pile, swing, x } of this.#rocks) pile.position.y = Course.moved(swing, x, round?.ticks ?? 0);
    const last = padsOf(this.#course).at(-1)!;
    const at = round ? round.position : { x: last.x + Math.sin(now * 0.7) * 0.9, y: last.y + 2.3 + Math.sin(now * 1.3) * 0.5 };
    this.#ship.position.set(at.x, at.y, 0);
    this.#ship.rotation.z = round ? round.angle : -Math.cos(now * 0.7) * 0.16;
    this.#ship.visible = !round || round.bang === 0;
    this.#pods.forEach(({ material, flame }, side) => {
      const by = pushes[side], color = by ? TEAM_COLORS[side]! : side ? PAINT.cyan : PAINT.pink;
      const fires = by ? round?.done ? 0 : by.pressed : Number(Math.sin(now * 2.6 + side * 2.2) > -0.5);
      paint(material, color, 0.12);
      flame.mesh.visible = fires > 0;
      flame.material.color.set(color);
      // The more of the team that presses, the larger it is.
      flame.mesh.scale.set(0.75 + fires * 0.4, (0.3 + fires * 0.7) * (0.85 + Math.sin(now * 40) * 0.15), 0.75 + fires * 0.4);
    });
    this.#beacon.position.set(last.x, last.y + 4 + Math.sin(now * 3) * 0.25, 0);
    this.#beacon.rotation.y = now * 1.5;
    this.#beacon.visible = !!round && !round.done && Math.abs(at.x - last.x) > 3;

    if (this.#bangs.risen(round, round?.setbacks ?? 0)) this.#confetti.burst(at.x, at.y, 0.5, 6);
    if (this.#landed.risen(round, Number(round?.done ?? false))) this.#confetti.burst(at.x, at.y + 1, 0.5, 7);
    this.#confetti.move(seconds);

    // The camera looks a bit ahead of the ship, and never far under the ground.
    const { width, height, insets, card } = this.#screen;
    const part = round && Math.hypot(at.x - this.#lookX, at.y - this.#lookY) < 9 ? Math.min(1, seconds * 5) : 1;
    this.#lookX += (at.x + (card ? 0 : 1.4) - this.#lookX) * part;
    this.#lookY += (at.y - this.#lookY) * part;
    const wide = card ? 8 : 11, tall = card ? 5.6 : 8.4;
    const x = card ? last.x : this.#lookX, y = card ? 1.9 : Math.max(2.9, this.#lookY);
    aim(this.camera, [x, y, 0], card ? [-0.18, 0.12, 1] : [0, 0.12, 1], wide, tall, width, height, insets);
    this.#lit.sun.position.set(x + 6, 14, 12);
    this.#lit.sun.target.position.set(x, 1, 0);
  }

  fit(width: number, height: number, insets: Insets, card: boolean): void {
    this.scene.background = card ? null : new Color(NIGHT);
    this.#screen = { width, height, insets, card };
  }
}
