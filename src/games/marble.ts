import {
  CanvasTexture, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshLambertMaterial, MeshMatcapMaterial, Path, Quaternion, Shape, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector3,
  type MeshStandardMaterial,
} from "three/webgpu";
import picture from "../art/marble.webp";
import { SEATS } from "../seats.ts";
import { Jobs } from "../sim/jobs.ts";
import { FIRST_GATE, FORWARD, GOAL_X, GOAL_Z, HALF, HOLE_RADIUS, Marble, MARBLE, RADIUS, SIDEWAYS } from "../sim/marble.ts";
import { aim, blockShape, Confetti, glossy, litScene, NIGHT, paint, PAINT, Toy, WOODEN, type Insets } from "../view/toys.ts";
import type { Game, Holder, Sight, View } from "./game.ts";

/** Radians the board leans at full tilt, on the screen. */
const LEAN = 0.2;
const THICK = 0.6;
const WALL = 0.65;
const FREE = "#d7def5";

/** What a steel ball mirrors: light from above, a dark horizon and the wood below. */
function steel(): CanvasTexture {
  const canvas = document.createElement("canvas"), size = canvas.width = canvas.height = 128, draw = canvas.getContext("2d")!;
  const sky = draw.createLinearGradient(0, 0, 0, size);
  for (const [at, color] of [[0, "#f4f7ff"], [0.3, "#c9d0dc"], [0.5, "#6d7484"], [0.56, "#454b5c"], [0.7, "#a98a6c"], [1, "#6b5544"]] as const) sky.addColorStop(at, color);
  draw.fillStyle = sky;
  draw.fillRect(0, 0, size, size);
  const shine = draw.createRadialGradient(46, 34, 2, 46, 34, 26);
  shine.addColorStop(0, "#ffffff");
  shine.addColorStop(1, "#ffffff00");
  draw.fillStyle = shine;
  draw.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

const pairs = (list: readonly number[]) => Array.from({ length: list.length / 2 }, (_, i) => [list[i * 2]!, list[i * 2 + 1]!] as const);
const boxes = (list: readonly number[]) => Array.from({ length: list.length / 4 }, (_, i) => {
  const [left, top, right, bottom] = list.slice(i * 4, i * 4 + 4) as [number, number, number, number];
  return { x: (left + right) / 2, z: (top + bottom) / 2, width: right - left, depth: bottom - top };
});

/** The board's plate, with real holes. */
function plate(): ExtrudeGeometry {
  const edge = HALF + 0.45, round = 0.9, shape = new Shape();
  shape.moveTo(-edge + round, -edge);
  shape.lineTo(edge - round, -edge).quadraticCurveTo(edge, -edge, edge, -edge + round);
  shape.lineTo(edge, edge - round).quadraticCurveTo(edge, edge, edge - round, edge);
  shape.lineTo(-edge + round, edge).quadraticCurveTo(-edge, edge, -edge, edge - round);
  shape.lineTo(-edge, -edge + round).quadraticCurveTo(-edge, -edge, -edge + round, -edge);
  for (const [x, z] of pairs(Marble.holes)) {
    const hole = new Path();
    hole.absarc(x, -z, HOLE_RADIUS, 0, Math.PI * 2);
    shape.holes.push(hole);
  }
  return new ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: false, curveSegments: 24 });
}

class MarbleView implements View<Marble> {
  readonly #lit = litScene(11, [-5, 15, 6]);
  readonly scene = this.#lit.scene;
  readonly camera = this.#lit.camera;
  readonly #board = new Group();
  readonly #ball: Mesh;
  readonly #turn = new Quaternion();
  readonly #at = new Vector3();
  readonly #gates: { bar: Mesh; material: MeshStandardMaterial }[] = [];
  /** The arrows at the board's edges: right, left, forward and back. */
  readonly #arrows: { mesh: Mesh; material: MeshStandardMaterial; control: number; sign: number }[] = [];
  readonly #flags: { mesh: Mesh; material: MeshStandardMaterial }[] = [];
  readonly #star: Mesh;
  readonly #confetti = new Confetti(0.35, 12);
  #cheered = false;

  constructor() {
    const stand = new Toy();
    const floor = new Mesh(new CylinderGeometry(30, 30, 0.4, 48), new MeshLambertMaterial({ color: "#07276e" }));
    floor.position.y = -4.6;
    floor.receiveShadow = true;
    stand.add(new CylinderGeometry(2.4, 3, 0.7, 32), PAINT.oak, [0, -4.1, 0]);
    stand.add(new CylinderGeometry(0.8, 1.7, 2.4, 24), PAINT.wood, [0, -2.6, 0]);
    stand.add(new SphereGeometry(1.1, 24, 16), PAINT.cyan, [0, -1.3, 0]);
    this.scene.add(floor, stand.mesh());

    const board = new Toy().add(plate(), PAINT.wood, [0, -THICK, 0], [-Math.PI / 2, 0, 0]);
    for (const [x, z] of pairs(Marble.holes)) {
      board.add(new TorusGeometry(HOLE_RADIUS + 0.03, 0.07, 8, 28), PAINT.bark, [x, 0, z], [Math.PI / 2, 0, 0]);
    }
    const rim = HALF + 0.22;
    for (const side of [-1, 1]) {
      board.block(HALF * 2 + 0.9, WALL + THICK, 0.44, PAINT.oak, [0, (WALL - THICK) / 2, side * rim], 0.2);
      board.block(0.44, WALL + THICK, HALF * 2 + 0.9, PAINT.oak, [side * rim, (WALL - THICK) / 2, 0], 0.2);
    }
    for (const { x, z, width, depth } of boxes(Marble.walls)) board.block(width, WALL, depth, PAINT.oak, [x, WALL / 2, z], 0.16);
    this.#board.add(board.mesh({ material: WOODEN }));

    const goal = new Toy();
    goal.add(new CylinderGeometry(0.95, 0.95, 0.06, 32), PAINT.lime, [GOAL_X, 0.02, GOAL_Z]);
    goal.add(new CylinderGeometry(0.62, 0.62, 0.06, 32), PAINT.wood, [GOAL_X, 0.04, GOAL_Z]);
    this.#board.add(goal.mesh({ casts: false }));

    const star = new Toy().add(new CylinderGeometry(0.09, 0.09, 2, 10), PAINT.oak, [0, 1, 0]);
    star.add(new ConeGeometry(0.6, 1.2, 3), PAINT.lime, [0.6, 1.6, 0], [0, 0, -Math.PI / 2]);
    this.#star = star.mesh();
    this.#star.position.set(GOAL_X - 0.75, 0, GOAL_Z - 0.75);
    this.#board.add(this.#star);

    pairs(Marble.checkpoints).slice(1).forEach(([x, z]) => {
      const material = glossy(FREE);
      const mesh = new Mesh(new TorusGeometry(0.62, 0.09, 8, 32), material);
      mesh.rotation.x = Math.PI / 2;
      mesh.position.set(x, 0.03, z);
      this.#board.add(mesh);
      this.#flags.push({ mesh, material });
    });
    for (const { x, z, width } of boxes(Marble.gates)) {
      const material = glossy(FREE), bar = new Mesh(blockShape(width - 0.1, WALL * 1.15, 0.34, 0.14), material);
      bar.position.set(x, WALL / 2, z);
      bar.castShadow = true;
      this.#board.add(bar);
      this.#gates.push({ bar, material });
    }
    const arrow = new ConeGeometry(0.55, 0.85, 3);
    arrow.rotateX(Math.PI / 2); // it points to +z, lying flat
    for (const [control, sign, x, z, turn] of [
      [SIDEWAYS, 1, 1, 0, Math.PI / 2], [SIDEWAYS, -1, -1, 0, -Math.PI / 2], [FORWARD, 1, 0, -1, Math.PI], [FORWARD, -1, 0, 1, 0],
    ] as const) {
      const material = glossy(FREE), mesh = new Mesh(arrow, material);
      mesh.position.set(x * (HALF + 1.15), 0.1, z * (HALF + 1.15));
      mesh.rotation.y = turn;
      mesh.castShadow = true;
      this.#board.add(mesh);
      this.#arrows.push({ mesh, material, control, sign });
    }

    this.#ball = new Mesh(new SphereGeometry(RADIUS, 32, 20), new MeshMatcapMaterial({ matcap: steel() }));
    this.#ball.castShadow = true;
    // Two grooves, since plain steel doesn't show that it rolls.
    const grooves = new Toy();
    for (const turn of [0, Math.PI / 2]) grooves.add(new TorusGeometry(RADIUS * 0.985, 0.022, 8, 32), PAINT.slate, [0, 0, 0], [turn, 0, 0]);
    this.#ball.add(grooves.mesh({ casts: false, receives: false }));
    this.#board.add(this.#ball, this.#confetti);
    this.scene.add(this.#board);
  }

  show({ round, players, now, seconds }: Sight<Marble>): void {
    const lean = round ? round.lean : { x: Math.sin(now * 1.1) * 0.7, y: Math.cos(now * 0.8) * 0.7 };
    this.#board.rotation.set(-lean.y * LEAN, 0, -lean.x * LEAN);
    const place = round ? round.position : { x: Math.sin(now * 0.9) * 1.1 + 4.4, y: 0, z: 1.4 + Math.cos(now * 0.9) * 0.7 };
    const x = place.x - this.#at.x, z = place.z - this.#at.z, far = Math.hypot(x, z);
    if (far > 0.0001 && far < 1) {
      this.#turn.setFromAxisAngle(new Vector3(z / far, 0, -x / far), far / RADIUS);
      this.#ball.quaternion.premultiply(this.#turn);
    }
    this.#at.set(place.x, 0, place.z);
    this.#ball.position.set(place.x, RADIUS + place.y, place.z);

    const holder = (control: number): Holder | undefined => players.find(player => Jobs.has(player.job, control));
    for (const { mesh, material, control, sign } of this.#arrows) {
      const by = holder(control), push = by ? Math.max(0, sign * (control === SIDEWAYS ? by.x : by.y)) : Math.max(0, sign * (control === SIDEWAYS ? lean.x : lean.y));
      paint(material, by ? SEATS[by.seat]!.color : FREE, 0.1 + push * 0.6);
      mesh.scale.setScalar(0.85 + push * 0.55);
    }
    this.#gates.forEach(({ bar, material }, i) => {
      const by = holder(FIRST_GATE + i), open = !by || by.left || by.right;
      paint(material, by ? SEATS[by.seat]!.color : FREE, open ? 0.35 : 0.1);
      bar.position.y += ((open ? -WALL * 0.66 : WALL / 2) - bar.position.y) * Math.min(1, seconds * 16);
    });
    this.#flags.forEach(({ material }, i) => paint(material, round && round.progress > i ? PAINT.lime : FREE, round && round.progress > i ? 0.4 : 0));
    this.#star.rotation.y = Math.sin(now * 2) * 0.3;
    if (round?.done && !this.#cheered) this.#confetti.burst(GOAL_X, 1, GOAL_Z, 6);
    this.#cheered = round?.done ?? false;
    this.#confetti.move(seconds);
  }

  fit(width: number, height: number, insets: Insets, card: boolean): void {
    this.scene.background = card ? null : new Color(NIGHT);
    aim(this.camera, [0, -0.4, 0.2], card ? [2, 11, 9] : [0, 13, 5.2], card ? 18 : 15.4, card ? 16 : 15.2, width, height, insets);
  }
}

export const marble: Game<Marble> = {
  id: MARBLE,
  name: "Shared Marble",
  goal: "Tilt the board together and roll the ball to the flag",
  controls: [
    { way: "sideways", name: "Left and right" }, { way: "forward", name: "Forward and back" },
    { way: "press", name: "First gate" }, { way: "press", name: "Second gate" },
  ],
  picture,
  pictureAlt: "A wooden labyrinth with a steel ball, two holes, a pink gate, a cyan gate and a lime flag",
  round: Marble,
  view: () => new MarbleView(),
  setbacks: ["fall", "falls"],
  progress: round => `Checkpoint ${round.progress} of ${Marble.checkpoints.length / 2 - 1}`,
};
