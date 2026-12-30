import {
  CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry,
} from "three/webgpu";
import picture from "../art/engines.webp";
import { SEATS } from "../seats.ts";
import { ENGINES, FEET, LEFT, RIGHT, Ship } from "../sim/engines.ts";
import { Jobs } from "../sim/jobs.ts";
import { aim, blockShape, Confetti, glossy, litScene, NIGHT, NO_INSETS, paint, PAINT, Toy, type Insets } from "../view/toys.ts";
import type { Game, Sight, View } from "./game.ts";

const FREE = "#d7def5";
const ROCK = 1.5;
const ROCKS = [PAINT.rock, PAINT.clay, "#cf7f57", "#e09a72"];
const STEEL = new MeshStandardMaterial({ color: PAINT.steel, roughness: 0.45 });

const pads = () => Array.from({ length: Ship.pads.length / 2 }, (_, i) => ({ x: Ship.pads[i * 2]!, y: Ship.pads[i * 2 + 1]! }));

/** The obstacles as piles of rock with moss on top, exactly as large as what the ship hits. The first block is the ground. */
function rocks(): Group {
  const group = new Group(), places: { at: Matrix4; color: string }[] = [], moss = new Toy();
  for (let i = 4; i < Ship.blocks.length; i += 4) {
    const [left, bottom, right, top] = Ship.blocks.slice(i, i + 4) as [number, number, number, number];
    const across = Math.max(1, Math.round((right - left) / ROCK)), up = Math.max(1, Math.round((top - bottom) / ROCK));
    const width = (right - left) / across, height = (top - bottom) / up;
    for (let x = 0; x < across; x++) for (let y = 0; y < up; y++) {
      const at = new Matrix4().makeScale(width, height, 2.2 + (x + y) % 2 * 0.25);
      at.setPosition(left + (x + 0.5) * width, bottom + (y + 0.5) * height, 0);
      places.push({ at, color: ROCKS[(x * 2 + y * 3 + i) % ROCKS.length]! });
    }
    const pad = pads().some(({ x, y }) => x > left && x < right && y === top);
    if (!pad) moss.block(right - left + 0.06, 0.32, 2.6, PAINT.lime, [(left + right) / 2, top - 0.15, 0], 0.14);
  }
  const mesh = new InstancedMesh(blockShape(1, 1, 1, 0.16), new MeshStandardMaterial({ roughness: 0.8 }), places.length);
  places.forEach(({ at, color }, i) => { mesh.setMatrixAt(i, at); mesh.setColorAt(i, new Color(color)); });
  mesh.castShadow = mesh.receiveShadow = true;
  return group.add(mesh, moss.mesh());
}

class EnginesView implements View<Ship> {
  readonly #lit = litScene(12, [6, 14, 12]);
  readonly scene = this.#lit.scene;
  readonly camera = this.#lit.camera;
  readonly #ship = new Group();
  readonly #pods: { material: MeshStandardMaterial; ring: MeshStandardMaterial; flames: { mesh: Mesh; material: MeshBasicMaterial }[] }[] = [];
  readonly #confetti = new Confetti(0.32, 7);
  readonly #beacon: Mesh;
  readonly #lamp = glossy(PAINT.lime, 0.6);
  #setbacks = 0;
  #cheered = false;
  #screen = { width: 1, height: 1, insets: NO_INSETS, card: false };
  #lookX = 2;
  #lookY = 2;

  constructor() {
    const ground = new Toy();
    ground.block(60, 4, 9, PAINT.navy, [14, -2, 0], 0.5);
    ground.block(60, 0.3, 9.3, "#1a459a", [14, -0.15, 0], 0.15);
    pads().forEach(({ x, y }, i, all) => {
      const last = i === all.length - 1, wide = Ship.reach + 0.3;
      ground.add(new CylinderGeometry(wide, wide + 0.12, 0.3, 40), PAINT.wood, [x, y - 0.13, 0]);
      ground.add(new CylinderGeometry(wide - 0.22, wide - 0.22, 0.05, 40), last ? PAINT.slate : PAINT.oak, [x, y + 0.01, 0]);
      for (let mark = 0; mark < 4; mark++) {
        const angle = (mark + 0.5) * Math.PI / 2;
        ground.add(blockShape(0.7, 0.05, 0.22, 0.02), last ? PAINT.lime : PAINT.wood, [x + Math.cos(angle) * 1.45, y + 0.03, Math.sin(angle) * 1.45], [0, Math.PI / 2 - angle, 0]);
      }
      if (last) this.#bulbs(x, y, wide - 0.08);
    });
    // Rocks and bushes, so that the height and the speed can be seen.
    for (const [x, z, size] of [[-3, -3, 1], [5.5, -3.2, 1.3], [12.6, -3, 1], [19.6, -3.4, 1.4], [25.5, -3, 1], [33.2, -3.2, 1.3]] as const) {
      ground.add(new CylinderGeometry(0.62 * size, 0.95 * size, 1.2 * size, 7), PAINT.clay, [x, 0.6 * size, z]);
      ground.add(new CylinderGeometry(0.42 * size, 0.62 * size, 0.9 * size, 7), PAINT.rock, [x, 1.6 * size, z]);
      ground.add(new CylinderGeometry(0.42 * size, 0.48 * size, 0.22 * size, 9), PAINT.lime, [x, 2.1 * size, z]);
      ground.add(new SphereGeometry(0.45 * size, 14, 10), PAINT.lime, [x + 1.3 * size, 0.2 * size, z + 0.4]);
      ground.add(new SphereGeometry(0.3 * size, 10, 8), PAINT.rock, [x - 1.25 * size, 0.12 * size, z + 0.3]);
    }
    this.scene.add(ground.mesh(), rocks());
    const clouds = new Toy();
    for (const [x, y, size] of [[0, 8.5, 1], [5, 11, 0.8], [13.4, 8.8, 1.1], [18, 11.4, 0.8], [27.4, 9, 1.1], [32, 11.5, 0.9]] as const) {
      for (const [dx, dy, r] of [[-0.9, 0, 0.6], [0, 0.25, 0.85], [0.95, 0, 0.55]] as const) clouds.add(new SphereGeometry(r * size, 16, 12), "#2f57ad", [x + dx * size, y + dy * size, -4.5]);
    }
    this.scene.add(clouds.mesh({ casts: false, receives: false }));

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
      const material = glossy(FREE), ring = glossy(FREE), pod = new Mesh(new CapsuleGeometry(0.25, 0.26, 6, 20), material);
      pod.position.set(side * 0.82, 0.05, 0);
      pod.castShadow = true;
      const nozzle = new Mesh(new CylinderGeometry(0.17, 0.24, 0.2, 18), STEEL);
      nozzle.position.set(side * 0.82, -0.36, 0);
      const band = new Mesh(new CylinderGeometry(0.28, 0.28, 0.14, 20), ring);
      band.position.set(side * 0.82, 0.06, 0);
      this.#ship.add(pod, nozzle, band);
      const shape = new ConeGeometry(0.17, 1, 12);
      shape.rotateX(Math.PI);
      shape.translate(0, -0.5, 0);
      const flames = [0, 1].map(() => {
        const flame = new MeshBasicMaterial({ color: FREE }), mesh = new Mesh(shape, flame);
        mesh.position.set(side * 0.82, -0.46, 0);
        this.#ship.add(mesh);
        return { mesh, material: flame };
      });
      this.#pods.push({ material, ring, flames });
    }
    this.#beacon = new Mesh(new ConeGeometry(0.45, 0.7, 4), this.#lamp);
    this.#beacon.rotation.x = Math.PI;
    this.scene.add(this.#ship, this.#confetti, this.#beacon);
  }

  /** The lights around the last pad. */
  #bulbs(x: number, y: number, away: number): void {
    const bulbs = new Toy();
    for (let i = 0; i < 14; i++) {
      const angle = i / 14 * Math.PI * 2;
      bulbs.add(new SphereGeometry(0.17, 12, 8), PAINT.bulb, [x + Math.cos(angle) * away, y + 0.06, Math.sin(angle) * away]);
    }
    this.scene.add(bulbs.mesh({ casts: false, receives: false, material: new MeshBasicMaterial({ vertexColors: true }) }));
  }

  show({ round, players, now, seconds }: Sight<Ship>): void {
    const last = pads().at(-1)!;
    const at = round ? round.position : { x: last.x + Math.sin(now * 0.7) * 0.9, y: last.y + 2.3 + Math.sin(now * 1.3) * 0.5 };
    this.#ship.position.set(at.x, at.y, 0);
    this.#ship.rotation.z = round ? round.angle : -Math.cos(now * 0.7) * 0.16;
    this.#ship.visible = !round || round.bang === 0;
    this.#pods.forEach(({ material, ring, flames }, side) => {
      const control = side === 0 ? LEFT : RIGHT, holders = players.filter(player => Jobs.has(player.job, control));
      const first = holders[0], second = holders[1] ?? first;
      paint(material, first ? SEATS[first.seat]!.color : side ? PAINT.cyan : PAINT.pink, 0.12);
      paint(ring, second ? SEATS[second.seat]!.color : PAINT.cream, 0.12);
      flames.forEach(({ mesh, material }, i) => {
        const by = holders[i];
        const fires = round ? !round.done && !!by && (Jobs.count(by.job) > 1 ? (side === 0 ? by.left : by.right) : by.left || by.right)
          : i === 0 && Math.sin(now * 2.6 + side * 2.2) > -0.5;
        mesh.visible = fires;
        if (!fires) return;
        material.color.set(by ? SEATS[by.seat]!.color : side ? PAINT.cyan : PAINT.pink);
        const shared = holders.length > 1;
        mesh.position.x = (side ? 0.82 : -0.82) + (shared ? (i ? 0.13 : -0.13) : 0);
        mesh.scale.set(shared ? 0.8 : 1.15, (shared ? 0.7 : 1) * (0.85 + Math.sin(now * 40 + i) * 0.15), shared ? 0.8 : 1.15);
      });
    });
    this.#beacon.position.set(last.x, last.y + 4 + Math.sin(now * 3) * 0.25, 0);
    this.#beacon.rotation.y = now * 1.5;
    this.#beacon.visible = !!round && !round.done && Math.abs(at.x - last.x) > 3;

    if (round && round.setbacks > this.#setbacks) this.#confetti.burst(at.x, at.y, 0.5, 6);
    this.#setbacks = round?.setbacks ?? 0;
    if (round?.done && !this.#cheered) this.#confetti.burst(at.x, at.y + 1, 0.5, 7);
    this.#cheered = round?.done ?? false;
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

export const engines: Game<Ship> = {
  id: ENGINES,
  name: "One Engine Each",
  goal: "Fly together and land gently on the pad with the lights",
  controls: [{ way: "press", name: "Left engine" }, { way: "press", name: "Right engine" }],
  picture,
  pictureAlt: "A small ship with a pink and a cyan engine over a round pad with lights",
  round: Ship,
  view: () => new EnginesView(),
  setbacks: ["bang", "bangs"],
  progress: round => {
    const far = Math.round(Ship.pads.at(-2)! - round.position.x);
    return Math.abs(far) < 2 ? "Land here" : far > 0 ? `Pad: ${far} to go →` : `← Pad: ${-far} back`;
  },
};
