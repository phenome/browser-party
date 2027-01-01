// Draws Wobbly Tower.
import {
  BoxGeometry, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, SphereGeometry,
} from "three/webgpu";
import { TEAM_COLORS } from "../seats.ts";
import { Blocks, PLINTH } from "../sim/blocks.ts";
import { CRANE, FETCH_TICKS, LOWER, SLIP_TICKS, TIP_TICKS, Tower } from "../sim/tower.ts";
import { aim, blockShape, clearAway, Confetti, glossy, litScene, NIGHT, NO_INSETS, paint, PAINT, Toy, type Insets } from "../view/toys.ts";
import type { Sight, View } from "./game.ts";
import { Rises } from "./rises.ts";
import { blocksOf, RISKY } from "./tower.ts";

const DEEP = 1.7;
const COLORS = [PAINT.cyan, PAINT.pink, PAINT.bulb];
/** Where the mast stands, behind the blocks, and the other end of the crane's arm. */
const MAST = -4.15, BACK = -1.55, END = 3.9;
/** The colors of a place that is good, risky, and one where the tower would fall. */
const GOOD = "#a6f03c", RISK = "#ffb02e", BAD = "#ff3b4e";

type State = Pick<Tower, "crane" | "lift" | "rope" | "angle" | "xs" | "fast" | "bend" | "fetch" | "tipping" | "tip" | "touching" | "slip" | "setbacks" | "done" | "ticks">;
interface Pose { x: number; y: number; turn: number }
interface Body { group: Group; pupils: Mesh[]; eyes: Mesh[]; mouth: Mesh; grin: Mesh; squash: number }
interface Loose { group: Group; vx: number; vy: number; spin: number }

/** Two rails with braces between them, lying along x and centered. */
function lattice(toy: Toy, long: number, high: number, deep: number, place: (along: number, up: number) => [number, number, number], upright: boolean): void {
  const bar = 0.17, size = (along: number, up: number) => upright ? [up, along] as const : [along, up] as const;
  for (const side of [-1, 1]) toy.block(...size(long, bar), deep, PAINT.lime, place(0, side * (high - bar) / 2), 0.06);
  const fields = Math.max(1, Math.round(long / high / 1.1)), step = long / fields, brace = Math.hypot(step, high - bar);
  for (let i = 0; i < fields; i++) {
    const turn = Math.atan2(high - bar, step) * (i % 2 ? -1 : 1);
    toy.add(blockShape(brace, 0.12, deep * 0.7, 0.05), PAINT.lime, place((i + 0.5) * step - long / 2, 0), [0, 0, upright ? Math.PI / 2 - turn : turn]);
  }
}

/** A light with its own color that one sees through. */
const glass = (opacity: number) => new MeshBasicMaterial({ transparent: true, opacity, depthWrite: false });

export class TowerView implements View<Tower> {
  readonly #lit = litScene(11, [5, 12, 11]);
  readonly scene = this.#lit.scene;
  readonly camera = this.#lit.camera;
  /** The part of the crane that climbs, what drives along it, and what hangs from that. */
  readonly #arm = new Group();
  readonly #trolley = new Group();
  readonly #drive = glossy(PAINT.pink, 0.1);
  readonly #arrows: Mesh[] = [];
  readonly #winch = glossy(PAINT.cyan, 0.1);
  readonly #drum: Mesh;
  readonly #rope: Mesh;
  readonly #hook = new Group();
  readonly #sock = new Group();
  readonly #gusts: Mesh[] = [];
  /** Where the block would land, and how that would be for the tower. */
  readonly #shade = glass(0.85);
  readonly #beam = glass(0.13);
  readonly #light = new Mesh(new BoxGeometry(1, 1, DEEP * 0.8), this.#beam);
  readonly #strip = new Mesh(new BoxGeometry(1, 0.13, DEEP + 0.14), this.#shade);
  readonly #pointer: Mesh;
  readonly #sign = new Group();
  readonly #clamp = new Group();
  readonly #confetti = new Confetti(0.32, 8);
  /** What belongs to these blocks, and which ones they are. */
  readonly #map = new Group();
  #built = "";
  #blocks = new Blocks();
  #bodies: Body[] = [];
  #loose: Loose[] = [];
  /** The last frame, from which what fell goes on falling. */
  #last: { count: number; poses: Pose[] } = { count: 0, poses: [] };
  readonly #falls = new Rises();
  readonly #set = new Rises();
  readonly #clamped = new Rises();
  readonly #stands = new Rises();
  #tilt = 0;
  #screen = { width: 1, height: 1, insets: NO_INSETS, card: false };
  #low = -1.6;
  #high = 6;
  #aside = 0;

  constructor() {
    const arm = new Toy(), long = END - MAST;
    lattice(arm, long, 0.62, 0.34, (along, up) => [(MAST + END) / 2 + along, 0.72 + up, BACK], false);
    arm.add(new CylinderGeometry(0.66, 0.66, 0.66, 36), PAINT.lime, [MAST, 0.72, BACK], [Math.PI / 2, 0, 0]);
    arm.add(new CylinderGeometry(0.34, 0.34, 0.8, 28), PAINT.bulb, [MAST, 0.72, BACK], [Math.PI / 2, 0, 0]);
    arm.block(0.34, 0.9, 0.5, PAINT.lime, [END, 0.72, BACK], 0.1);
    this.#arm.add(arm.mesh());

    const body = new Mesh(blockShape(0.92, 0.4, 2.2, 0.14), this.#drive);
    body.position.set(0, 0.16, -0.85);
    body.castShadow = true;
    this.#trolley.add(body);
    for (const side of [-1, 1]) {
      const arrow = new Mesh(new ConeGeometry(0.24, 0.4, 3).rotateZ(-side * Math.PI / 2), this.#drive);
      arrow.position.set(side * 0.78, 0.16, 0.1);
      this.#trolley.add(arrow);
      this.#arrows.push(arrow);
    }
    this.#drum = new Mesh(new CylinderGeometry(0.27, 0.27, 0.24, 8).rotateX(Math.PI / 2), this.#winch);
    this.#drum.position.set(0, 0.16, 0.36);
    this.#trolley.add(this.#drum);
    this.#arm.add(this.#trolley, this.#sock);

    this.#rope = new Toy().add(new CylinderGeometry(0.055, 0.055, 1, 10).translate(0, -0.5, 0), PAINT.wood).mesh();
    const clip = new Mesh(blockShape(0.56, 0.24, 0.56, 0.08), this.#winch);
    clip.position.y = 0.1;
    clip.castShadow = true;
    this.#hook.add(clip, new Toy().add(new SphereGeometry(0.15, 14, 10), PAINT.wood, [0, 0.27, 0]).mesh());

    const pole = new Toy().add(new CylinderGeometry(0.05, 0.05, 0.9, 8), PAINT.steel, [0, 0.45, 0]);
    const sock = new Toy();
    for (let i = 0; i < 4; i++) sock.add(new CylinderGeometry(0.2 - i * 0.035, 0.235 - i * 0.035, 0.28, 16).rotateZ(-Math.PI / 2), i % 2 ? PAINT.cream : "#ff7a2f", [0.14 + i * 0.28, 0, 0]);
    const flies = sock.mesh();
    flies.position.y = 0.85;
    this.#sock.add(pole.mesh(), flies);
    this.#sock.position.set(END, 1.1, BACK);
    const gust = glass(0.28);
    for (let i = 0; i < 7; i++) {
      const mesh = new Mesh(new BoxGeometry(1, 0.045, 0.045), gust);
      this.#gusts.push(mesh);
      this.scene.add(mesh);
    }

    this.#pointer = new Mesh(new ConeGeometry(0.34, 0.55, 4).rotateX(Math.PI), glossy(PAINT.lime, 0.6));
    const sign = new Toy();
    sign.add(new CylinderGeometry(0.62, 0.62, 0.16, 3).rotateX(Math.PI / 2), PAINT.bulb);
    sign.block(0.13, 0.34, 0.1, PAINT.ink, [0, 0.1, 0.09], 0.05);
    sign.add(new SphereGeometry(0.08, 10, 8), PAINT.ink, [0, -0.19, 0.1]);
    this.#sign.add(sign.mesh({ casts: false }));
    this.scene.add(this.#map, this.#arm, this.#rope, this.#hook, this.#strip, this.#light, this.#pointer, this.#sign, this.#clamp, this.#confetti);
  }

  /** Makes the same blocks as the match, and builds them if they aren't there yet. */
  #build(seed: number, level: number): void {
    const name = `${seed} ${level}`;
    if (name === this.#built) return;
    this.#built = name;
    const blocks = this.#blocks = blocksOf(seed, level);
    clearAway(this.#map);
    clearAway(this.#clamp);
    this.#loose = [];
    this.#last = { count: 0, poses: [] };
    this.#low = this.#high = NaN;
    this.#bodies = Array.from({ length: blocks.count }, (_, i) => this.#body(i));
    this.#map.add(...this.#bodies.map(({ group }) => group));

    const ground = new Toy(), tall = blocks.topOf(blocks.count) + 14;
    ground.add(new CylinderGeometry(40, 40, 0.5, 48), "#0a2f7d", [0, -1.95, 0]);
    ground.add(new CylinderGeometry(5.1, 5.25, 0.55, 64).scale(1, 1, 0.55), PAINT.oak, [-0.5, -1.45, -0.4]);
    ground.add(new CylinderGeometry(5, 5.1, 0.3, 64).scale(1, 1, 0.55), PAINT.wood, [-0.5, -1.15, -0.4]);
    ground.block(PLINTH * 2, 1.1, DEEP + 0.3, PAINT.cream, [0, -0.55, 0], 0.14);
    ground.block(PLINTH * 2 + 0.3, 0.3, DEEP + 0.6, PAINT.oak, [0, -0.9, 0], 0.1);
    ground.add(new SphereGeometry(0.95, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), PAINT.lime, [MAST, -1.02, BACK]);
    lattice(ground, tall, 0.72, 0.4, (along, up) => [MAST + up, tall / 2 - 0.6 + along, BACK], true);
    for (const [x, z, size] of [[3.1, -1.4, 0.55], [3.75, -0.7, 0.34], [-2.6, 1, 0.3]] as const) ground.add(new SphereGeometry(size, 16, 12), "#7fae1c", [x, -0.95, z]);
    const clouds = new Toy();
    for (let i = 0, y = 2; y < tall; i++, y += 2.3) {
      const x = (i % 2 ? 3.9 : -2.6) + i * 1.3 % 1.7;
      for (const [dx, dy, r] of [[-0.9, 0, 0.55], [0, 0.25, 0.8], [0.95, 0, 0.5]] as const) clouds.add(new SphereGeometry(r, 16, 12), "#17439b", [x + dx, y + dy, -5]);
    }
    // The lines to reach: one where the tower is made fast, and the last one in black and white.
    const lines = new Toy();
    for (let built = blocks.section; built < blocks.count + blocks.section; built += blocks.section) {
      const last = built >= blocks.count, y = blocks.topOf(Math.min(built, blocks.count));
      for (let i = 0; i < 20; i++) {
        const x = -3.55 + i * 0.4;
        if (last) for (const row of [0, 1]) lines.add(new BoxGeometry(0.4, 0.17, 0.08), (i + row) % 2 ? PAINT.ink : PAINT.cream, [x, y - 0.17 * row - 0.085, -1.05]);
        else if (i % 2) lines.block(0.5, 0.13, 0.08, PAINT.bulb, [x, y - 0.065, -1.05], 0.05);
      }
    }
    this.#map.add(ground.mesh(), clouds.mesh({ casts: false, receives: false }), lines.mesh({ casts: false }));
  }

  /** A block, standing on its middle of mass. */
  #shape(i: number): Mesh {
    const toy = new Toy(), color = COLORS[i % COLORS.length]!, [left, right, upperLeft, upperRight] = this.#blocks.parts.slice(i * 4, i * 4 + 4) as [number, number, number, number], high = this.#blocks.heights[i]!;
    if (right - left === upperRight - upperLeft) toy.block(right - left, high, DEEP, color, [(left + right) / 2, high / 2, 0], 0.13);
    else for (const [from, to, above] of [[left, right, 0], [upperLeft, upperRight, 1]] as const) {
      // The narrow half reaches into the wide one, whose round edges would leave a gap.
      const narrow = to - from < Math.max(right - left, upperRight - upperLeft) - 0.01, into = narrow ? 0.2 : 0;
      toy.block(to - from, high / 2 + into, DEEP - (narrow ? 0.08 : 0), color, [(from + to) / 2, high * (0.25 + above * 0.5) + into * (above ? -0.5 : 0.5), 0], 0.13);
    }
    return toy.mesh();
  }

  /** A block with a face, so that the tower can worry. */
  #body(i: number): Body {
    const group = new Group(), [left, right, upperLeft, upperRight] = this.#blocks.parts.slice(i * 4, i * 4 + 4) as [number, number, number, number], high = this.#blocks.heights[i]!;
    const below = right - left >= upperRight - upperLeft, even = Math.abs(right - left - upperRight + upperLeft) < 0.01;
    const x = below ? (left + right) / 2 : (upperLeft + upperRight) / 2, y = even ? high / 2 : high * (below ? 0.27 : 0.73), face = DEEP / 2;
    const size = even ? 1 : 0.8, eyes: Mesh[] = [], pupils: Mesh[] = [];
    const part = (radius: number, color: string, deep: number) => new Toy().add(new SphereGeometry(radius, 18, 12).scale(1, 1, deep), color).mesh({ casts: false, receives: false });
    for (const side of [-1, 1]) {
      const eye = part(0.15 * size, "#fffaf0", 0.35), pupil = part(0.075 * size, PAINT.ink, 0.4);
      eye.position.set(x + side * 0.24 * size, y + 0.1 * size, face);
      pupil.position.z = 0.045 * size;
      eye.add(pupil);
      eyes.push(eye);
      pupils.push(pupil);
    }
    const mouth = part(0.1 * size, PAINT.ink, 0.3);
    mouth.position.set(x, y - 0.18 * size, face);
    const grin = new Toy().add(new SphereGeometry(0.17 * size, 18, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.9, 0.25), PAINT.ink, [x, y - 0.1 * size, face]).mesh({ casts: false, receives: false });
    group.add(this.#shape(i), ...eyes, mouth, grin);
    return { group, eyes, pupils, mouth, grin, squash: 0 };
  }

  /** On a card the crane swings a block over a small tower. */
  #demo(now: number): State {
    const blocks = this.#blocks, rope = 1.5;
    return {
      crane: Math.sin(now * 0.8) * 0.9, lift: blocks.topOf(3) + 0.9 + rope + blocks.heights[3]!, rope, angle: -Math.cos(now * 0.8) * 0.16, xs: [0.1, -0.2, 0.15],
      fast: 0, bend: Math.sin(now * 1.4) * 0.012, fetch: 0, tipping: 0, tip: 0, touching: false, slip: 0, setbacks: 0, done: false, ticks: 0,
    };
  }

  /** Where each block of the tower is now. What tips turns around the edge it falls over. */
  #poses({ xs, fast, bend, tipping, tip }: State): Pose[] {
    const blocks = this.#blocks, base = blocks.topOf(fast);
    const poses = xs.map((x, i) => {
      const y = blocks.topOf(i), high = Math.max(0, y - base);
      return { x: x + Blocks.bent(bend, high), y, turn: -2 * bend * high };
    });
    if (tipping > 0 && poses[tip]) {
      const side = Math.sign(blocks.lean(tip, xs)), part = 1 - tipping / TIP_TICKS, turn = -side * (part ** 3 * 0.75 + part * 0.07), pivot = poses[tip];
      const edge = (side > 0 ? blocks.end(tip, xs) : blocks.start(tip, xs)) - xs[tip]! + pivot.x, sin = Math.sin(turn), cos = Math.cos(turn), { y: floor } = pivot;
      for (let i = tip; i < poses.length; i++) {
        const { x, y, turn: own } = poses[i]!, dx = x - edge, dy = y - floor;
        poses[i] = { x: edge + dx * cos - dy * sin, y: floor + dx * sin + dy * cos, turn: own + turn };
      }
    }
    return poses;
  }

  /** Something that was a block a moment ago falls. */
  #drop(body: Body, { x, y, turn }: Pose, push: number): void {
    const group = body.group.clone();
    group.position.set(x, y, 0);
    group.rotation.z = turn;
    group.scale.setScalar(1);
    group.visible = true;
    this.#map.add(group);
    this.#loose.push({ group, vx: push * (1.4 + Math.random()), vy: 0.5, spin: -push * (1.5 + Math.random() * 2) });
  }

  show({ round, pushes, now, seconds }: Sight<Tower>): void {
    this.#build(round?.seed ?? 7, round?.level ?? 1);
    const state: State = round ?? this.#demo(now), blocks = this.#blocks, { xs, fast, lift, crane, rope } = state;
    const count = xs.length, top = blocks.topOf(count), poses = this.#poses(state), last = this.#last;
    const carries = state.fetch === 0 && state.tipping === 0 && count < blocks.count;
    const fastens = Tower.fastens(count, fast, blocks), worst = fastens ? 0 : blocks.worst(xs, fast);
    const scared = state.tipping > 0 || state.slip > 8 || Math.abs(worst) >= RISKY;

    // What fell since the last frame goes on falling from where it was.
    if (this.#falls.risen(round, state.setbacks)) {
      const held = last.poses[last.count];
      if (count < last.count) for (let i = count; i < last.count; i++) this.#drop(this.#bodies[i]!, last.poses[i]!, last.poses[i]!.turn > 0 ? -1 : 1);
      else if (held) this.#drop(this.#bodies[count]!, held, held.turn > 0 ? -1 : 1);
    }
    for (const one of this.#loose) {
      one.vy -= 13 * seconds;
      one.group.position.x += one.vx * seconds;
      one.group.position.y += one.vy * seconds;
      one.group.position.z += 1.6 * seconds;
      one.group.rotation.z += one.spin * seconds;
      if (one.group.position.y < -14) one.group.removeFromParent();
    }
    this.#loose = this.#loose.filter(({ group }) => group.parent);

    // The block on the rope tilts with it, and over the edge that it slides off.
    const hangs = { x: crane + rope * Math.sin(state.angle), y: lift - rope * Math.cos(state.angle) };
    if (carries) {
      const high = blocks.heights[count]!, at = [...xs, hangs.x - Blocks.bent(state.bend, top - blocks.topOf(fast))];
      const wish = state.touching ? -Math.sign(blocks.lean(count, at)) * state.slip / SLIP_TICKS * 0.5 : state.angle * 0.7;
      this.#tilt += (wish - this.#tilt) * Math.min(1, seconds * 14);
      poses.push({ x: hangs.x + Math.sin(this.#tilt) * high, y: hangs.y - Math.cos(this.#tilt) * high, turn: this.#tilt });
      this.#guide(state, at, top, poses[count]!, now);
    }
    this.#strip.visible &&= carries;
    this.#light.visible &&= carries;
    this.#pointer.visible &&= carries;

    if (this.#set.risen(round, count)) this.#bodies[count - 1]!.squash = 1;
    this.#bodies.forEach((body, i) => {
      const pose = poses[i], { group } = body;
      group.visible = !!pose;
      if (!pose) return;
      body.squash = Math.max(0, body.squash - seconds * 2.6);
      const flat = Math.sin(body.squash * Math.PI * 3) * body.squash * 0.1;
      const grown = i === count && round ? Math.min(1, (state.ticks - this.#since(count, state)) / 9) : 1;
      group.position.set(pose.x, pose.y, 0);
      group.rotation.z = pose.turn;
      group.scale.set((1 + flat * 0.6) * grown, (1 - flat) * grown, grown);
      // Everybody watches the block that comes, and it looks where it goes.
      const to = i === count ? { x: poses[count - 1]?.x ?? 0, y: top } : poses[count] ?? { x: hangs.x, y: hangs.y };
      const dx = to.x - pose.x, dy = to.y - pose.y, far = Math.hypot(dx, dy) || 1, fear = scared && i >= fast ? 1 : 0;
      for (const pupil of body.pupils) pupil.position.set(dx / far * 0.06, dy / far * 0.06, pupil.position.z);
      for (const eye of body.eyes) eye.scale.setScalar(1 + fear * (0.28 + Math.sin(now * 22 + i) * 0.04));
      body.grin.visible = state.done;
      body.mouth.visible = !state.done;
      body.mouth.scale.set(fear ? 0.85 : 1.25, fear ? 1.2 : 0.32, 1);
    });

    this.#drawCrane(state, pushes, now, hangs);
    this.#drawWind(round ? Blocks.blows(blocks.wind, round.seed, state.ticks) : 0, now, seconds, lift);
    this.#hold(state, poses, fastens ? 1 - state.fetch / FETCH_TICKS : 0);

    this.#sign.visible = !!round && !state.done && state.tipping === 0 && Math.abs(worst) >= RISKY && !fastens;
    const tower = poses[count - 1] ?? { x: 0, y: 0 };
    this.#sign.position.set(Math.max(-2.9, Math.min(3.7, tower.x + Math.sign(worst) * 1.9)), top - 0.3, 1.3);
    this.#sign.rotation.z = Math.sin(now * 9) * 0.12;
    this.#sign.scale.setScalar(1 + Math.sin(now * 9) * 0.08);

    if (this.#clamped.risen(round, fast)) this.#confetti.burst(tower.x, top, 0.8, 4);
    if (this.#stands.risen(round, Number(state.done))) this.#confetti.burst(tower.x, top + 0.5, 0.8, 7);
    this.#confetti.move(seconds);
    this.#last = { count, poses };
    this.#look(state, top, seconds);
  }

  /** The tick at which the crane got the block it has now. */
  #got = { name: "", at: 0 };
  #since(count: number, { ticks, setbacks }: State): number {
    const name = `${this.#built} ${count} ${setbacks}`;
    if (name !== this.#got.name) this.#got = { name, at: ticks };
    return this.#got.at;
  }

  /** Shows where the block would land, and in which color that would leave the tower. Beside the tower, a marker shows where that is. */
  #guide({ xs, fast, bend }: State, at: number[], top: number, block: Pose, now: number): void {
    const blocks = this.#blocks, count = xs.length, above = blocks.start(count, at) < blocks.end(count, at);
    const lean = Math.abs(blocks.worst(at, fast)), high = top - blocks.topOf(fast);
    const color = lean >= 0.96 ? BAD : lean >= RISKY ? RISK : GOOD, shift = Blocks.bent(bend, high);
    this.#shade.color.set(color);
    this.#beam.color.set(color);
    const from = blocks.parts[count * 4]!, to = blocks.parts[count * 4 + 1]!, floor = top + 0.07, tall = block.y - floor;
    this.#strip.visible = above;
    this.#strip.position.set(at[count]! + shift + (from + to) / 2, top + 0.02, 0);
    this.#strip.rotation.z = -2 * bend * high;
    this.#strip.scale.x = to - from;
    this.#light.visible = above && tall > 0.05;
    this.#light.scale.set(to - from, Math.max(0.01, tall), 1);
    this.#light.position.set(block.x + (from + to) / 2, floor + tall / 2, 0);
    this.#pointer.visible = !above;
    this.#pointer.position.set(blocks.middle(xs) + shift, top + 0.6 + Math.sin(now * 5) * 0.14, 0);
    this.#pointer.rotation.y = now * 2;
  }

  #drawCrane({ crane, lift, rope, angle }: State, pushes: Sight<Tower>["pushes"], now: number, hangs: { x: number; y: number }): void {
    const x = pushes[CRANE]?.x ?? 0, pressed = pushes[LOWER]?.pressed ?? 0;
    this.#arm.position.y = lift;
    this.#trolley.position.x = crane;
    paint(this.#drive, pushes.length ? TEAM_COLORS[CRANE]! : PAINT.pink, 0.1 + Math.abs(x) * 0.5);
    this.#arrows.forEach((arrow, i) => arrow.scale.setScalar(0.9 + Math.max(0, i ? x : -x) * 0.7));
    paint(this.#winch, pushes.length ? TEAM_COLORS[LOWER]! : PAINT.cyan, 0.1 + pressed * 0.6);
    this.#drum.rotation.z = -rope * 4;
    this.#drum.scale.setScalar(1 + pressed * 0.3);
    this.#rope.position.set(crane, lift, 0);
    this.#rope.rotation.z = angle;
    this.#rope.scale.y = rope;
    this.#hook.position.set(hangs.x, hangs.y, 0);
    this.#hook.rotation.z = angle;
    this.#hook.scale.setScalar(1 + pressed * 0.15 + Math.sin(now * 18) * pressed * 0.02);
  }

  #drawWind(blows: number, now: number, seconds: number, lift: number): void {
    const windy = this.#blocks.wind > 0, strong = Math.abs(blows), side = blows < 0 ? -1 : 1;
    this.#sock.visible = windy;
    this.#sock.children[1]!.rotation.set(0, side < 0 ? Math.PI : 0, -Math.max(0, 1.35 - strong * 2.2) + Math.sin(now * 9) * 0.06);
    this.#gusts.forEach((gust, i) => {
      gust.visible = windy && strong > 0.15;
      let x = gust.position.x + blows * (7 + i % 3 * 2) * seconds;
      if (Math.abs(x) > 6) x = -side * 6;
      gust.position.set(x, lift - 0.6 - i * 1.37 % 5.5, i % 2 ? -2.2 : 1.1);
      gust.scale.x = 0.3 + strong * 1.3;
    });
  }

  /** The clamp that comes from the mast and holds the tower below `fast`, or `closing` around its top. */
  #hold({ xs, fast }: State, poses: readonly Pose[], closing: number): void {
    const built = closing > 0 ? xs.length : fast, clamp = this.#clamp;
    clamp.visible = built > 0;
    if (!built) return;
    if (clamp.name !== `${this.#built} ${built}`) {
      clamp.name = `${this.#built} ${built}`;
      clearAway(clamp);
      const from = this.#blocks.parts[built * 4 - 4]!, to = this.#blocks.parts[built * 4 - 3]!, wide = to - from + 0.34, middle = (from + to) / 2, toy = new Toy();
      for (const z of [-1, 1]) toy.block(wide, 0.24, 0.13, PAINT.lime, [middle, 0, z * (DEEP / 2 + 0.1)], 0.05);
      for (const side of [-1, 1]) {
        toy.block(0.13, 0.22, DEEP + 0.2, PAINT.lime, [middle + side * (wide / 2 - 0.03), 0, 0], 0.05);
        toy.add(new SphereGeometry(0.1, 12, 8), PAINT.bulb, [middle + side * (wide / 2 - 0.16), 0, DEEP / 2 + 0.17]);
      }
      // The mast is that far from where the block is once it is held.
      const long = xs[built - 1]! + middle - wide / 2 - MAST + 0.2;
      toy.block(long, 0.2, 0.2, PAINT.lime, [middle - wide / 2 + 0.2 - long / 2, 0, -DEEP / 2 - 0.3], 0.06);
      clamp.add(toy.mesh());
    }
    const part = closing > 0 ? 1 - (1 - closing) ** 3 : 1;
    clamp.position.set(poses[built - 1]!.x - (1 - part) * 7, this.#blocks.topOf(built - 1) + 0.2, 0);
  }

  /** The camera shows the top of the tower, the crane and the next line. */
  #look({ xs, fast, lift }: State, top: number, seconds: number): void {
    const { width, height, insets, card } = this.#screen, blocks = this.#blocks;
    const line = blocks.topOf(Math.min(blocks.count, fast + blocks.section));
    const low = card ? -1.7 : Math.max(-1.75, top - 3), high = card ? lift + 1.5 : Math.max(lift + 1.7, line + 0.5);
    const part = Number.isNaN(this.#low) || card ? 1 : Math.min(1, seconds * 2.5);
    this.#low = part === 1 ? low : this.#low + (low - this.#low) * part;
    this.#high = part === 1 ? high : this.#high + (high - this.#high) * part;
    // And it follows a tower that grows to a side.
    const out = blocks.middle(xs), aside = Math.sign(out) * Math.max(0, Math.abs(out) - 2.2);
    this.#aside += (aside - this.#aside) * part;
    const middle = (this.#low + this.#high) / 2;
    aim(this.camera, [this.#aside - 0.2, middle, 0], card ? [0.15, 0.1, 1] : [0, 0.1, 1], 9.4, this.#high - this.#low, width, height, insets);
    this.#lit.sun.position.set(5, middle + 11, 11);
    this.#lit.sun.target.position.set(0, middle, 0);
  }

  fit(width: number, height: number, insets: Insets, card: boolean): void {
    this.scene.background = card ? null : new Color(NIGHT);
    this.#screen = { width, height, insets, card };
  }
}
