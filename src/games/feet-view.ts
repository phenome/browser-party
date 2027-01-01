// Draws Two Left Feet.
import {
  CapsuleGeometry, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry, TorusGeometry, Vector3,
  type Material,
} from "three/webgpu";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { TEAM_COLORS } from "../seats.ts";
import { COMING_DOWN, DOWN, DROPPED, FALL_TICKS, GRIP, HIPS, LIFTED, type Robot } from "../sim/feet.ts";
import { HEEL, HURDLE, NOWHERE, TOE, Trail } from "../sim/path.ts";
import { aim, blockShape, clearAway, Confetti, glossy, litScene, NIGHT, NO_INSETS, paint, PAINT, Toy, WOODEN, type Insets } from "../view/toys.ts";
import type { Sight, View } from "./game.ts";
import { Rises } from "./rises.ts";

/** Half of the way's depth, and how far each boot is from its middle. The left one is behind the right one. */
const DEEP = 1.15;
const SIDE = 0.36;
/** The body's half width, where the legs start under its middle, and the ankle over the sole. */
const ROUND = 0.62;
const HIP = 0.46;
const ANKLE = 0.42;
/** Each half of a leg. */
const BONE = 0.7;
const PLANKS = [PAINT.wood, "#eab985", "#f6cd9c", "#e6b27a"];
const BAD = "#ff5a3c";
/** The seconds in which it gets down on its nose, and in which it lands at the flag again. */
const DIVE = 0.38;
const ARRIVE = 0.45;
/** And those in which it topples off the way at a gap. */
const TOPPLE = 0.35;

const ICE = new MeshStandardMaterial({ color: "#b9ecff", roughness: 0.12, metalness: 0.1 });
const LIGHTS = new MeshBasicMaterial({ vertexColors: true });

const mix = (from: number, to: number, part: number) => from + (to - from) * part;
const upTo1 = (n: number) => Math.max(0, Math.min(1, n));

/** What one leg is drawn with. */
interface Leg { boot: Group; paint: MeshStandardMaterial; thigh: Mesh; shin: Mesh; knee: Mesh; ring: Group; good: Mesh; bad: Mesh; marks: MeshBasicMaterial; pointer: Mesh }
interface Arm { group: Group; elbow: Group }

export class FeetView implements View<Robot> {
  readonly #lit = litScene(10, [5, 13, 11]);
  readonly scene = this.#lit.scene;
  readonly camera = this.#lit.camera;
  readonly #body = new Group();
  readonly #looks = new Group();
  readonly #arms: Arm[] = [];
  readonly #legs: Leg[] = [];
  readonly #eyes: Record<"happy" | "wide" | "dizzy", Mesh>;
  readonly #mouths: Record<"happy" | "wide", Mesh>;
  readonly #stars = new Group();
  readonly #bob: Mesh;
  readonly #confetti = new Confetti(0.24, 7);
  readonly #beacon: Mesh;
  /** What belongs to this way, and which one it is. */
  readonly #map = new Group();
  #built = "";
  #trail = new Trail();
  #flags: { cloth: Mesh; paint: MeshStandardMaterial }[] = [];
  readonly #flagged = new Rises();
  readonly #finished = new Rises();
  #wasDown = false;
  /** Ticks for which it still had to lie there in the last frame. */
  #lay = 0;
  /** Seconds since it came back at a flag, and since a foot last moved. */
  #back = 9;
  #waited = 0;
  /** How the body sways: forward, and to the viewer. Each follows what the feet do, like a spring. */
  #lean = { at: 0, speed: 0 };
  #roll = { at: 0, speed: 0 };
  #squash = { at: 0, speed: 0 };
  #feetWere = [DOWN, DOWN];
  #screen = { width: 1, height: 1, insets: NO_INSETS, card: false };
  #lookX = 0;
  #lookY = 1.4;

  constructor() {
    const ball = (width: number, height: number, depth: number) => new SphereGeometry(1, 30, 20).scale(width, height, depth);
    // It looks toward the viewer here, and is turned to where it goes below.
    const body = new Toy();
    body.add(ball(ROUND, ROUND * 0.94, ROUND * 0.92), PAINT.cream);
    body.add(ball(0.5, 0.37, 0.2), PAINT.ink, [0, 0.06, 0.45]);
    body.add(new TorusGeometry(1, 0.06, 10, 40).scale(0.5, 0.37, 0.6), PAINT.wood, [0, 0.06, 0.47]);
    for (const side of [-1, 1]) {
      body.add(new CylinderGeometry(0.2, 0.2, 0.14, 24), PAINT.lime, [side * ROUND, 0.08, 0], [0, 0, Math.PI / 2]);
      body.add(ball(0.13, 0.13, 0.13), PAINT.wood, [side * 0.56, -0.2, 0.06]);
      body.add(ball(0.085, 0.07, 0.03), "#ff8fb4", [side * 0.33, -0.08, 0.62]);
    }
    body.add(new CylinderGeometry(0.1, 0.13, 0.08, 18), PAINT.lime, [0, ROUND * 0.94, 0]);
    this.#looks.add(body.mesh());

    const bright = new MeshBasicMaterial({ color: PAINT.cream }), tongue = new MeshBasicMaterial({ color: "#ff6f9f" });
    const pair = (shape: (side: number) => CapsuleGeometry | TorusGeometry | SphereGeometry, y: number) =>
      new Mesh(mergeGeometries([-1, 1].map(side => shape(side).translate(side * 0.19, y, 0.665))), bright);
    const cross = (turn: number) => new CapsuleGeometry(0.02, 0.13, 4, 8).rotateZ(turn);
    this.#eyes = {
      happy: pair(() => new TorusGeometry(0.075, 0.022, 8, 18, Math.PI), 0.1),
      wide: pair(() => new SphereGeometry(0.085, 16, 12).scale(1, 1.2, 0.3), 0.13),
      dizzy: pair(() => mergeGeometries([cross(0.8), cross(-0.8)]) as CapsuleGeometry, 0.12),
    };
    this.#mouths = {
      happy: new Mesh(new SphereGeometry(0.1, 18, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 1.1, 0.25).translate(0, -0.02, 0.665), tongue),
      wide: new Mesh(new SphereGeometry(0.075, 18, 12).scale(1, 1.25, 0.3).translate(0, -0.09, 0.66), tongue),
    };
    this.#looks.add(...Object.values(this.#eyes), ...Object.values(this.#mouths));

    const stick = new Toy().add(new CylinderGeometry(0.03, 0.04, 0.2, 10), PAINT.wood, [0, 0.1, 0]).add(ball(0.12, 0.12, 0.12), PAINT.lime, [0, 0.27, 0]);
    this.#bob = stick.mesh();
    this.#bob.position.y = ROUND * 0.94;
    this.#looks.add(this.#bob);

    for (const side of [-1, 1]) {
      const group = new Group(), elbow = new Group();
      const upper = new Toy().add(new CapsuleGeometry(0.075, 0.24, 6, 14), PAINT.cream, [0, -0.18, 0]);
      const lower = new Toy().add(ball(0.095, 0.095, 0.095), PAINT.wood).add(new CapsuleGeometry(0.07, 0.2, 6, 14), PAINT.cream, [0, -0.18, 0]);
      lower.add(new CylinderGeometry(0.1, 0.1, 0.06, 16), PAINT.wood, [0, -0.32, 0]).add(ball(0.13, 0.13, 0.11), PAINT.cream, [0, -0.44, 0]);
      for (const finger of [-0.5, 0, 0.5]) lower.add(new CapsuleGeometry(0.045, 0.1, 4, 10), PAINT.cream, [Math.sin(finger) * 0.17, -0.44 - Math.cos(finger) * 0.15, 0], [0, 0, finger]);
      elbow.add(lower.mesh());
      elbow.position.y = -0.36;
      group.add(upper.mesh(), elbow);
      group.position.set(side * (ROUND - 0.05), -0.18, 0.05);
      this.#looks.add(group);
      this.#arms.push({ group, elbow });
    }
    this.#body.add(this.#looks);

    for (const [leg, color] of [PAINT.pink, PAINT.cyan].entries()) {
      const coat = glossy(color, 0.12), boot = new Group(), long = TOE + HEEL, middle = (TOE - HEEL) / 2;
      const shapes = [
        blockShape(long, 0.13, 0.5, 0.06).translate(middle, 0.065, 0),
        new SphereGeometry(1, 24, 16).scale(0.27, 0.22, 0.25).translate(TOE - 0.25, 0.17, 0),
        blockShape(0.44, 0.3, 0.42, 0.14).translate(-0.06, 0.24, 0),
        new CylinderGeometry(0.19, 0.21, 0.26, 22).translate(-0.08, 0.42, 0),
        new TorusGeometry(0.19, 0.055, 10, 24).rotateX(Math.PI / 2).translate(-0.08, 0.54, 0),
        ...[0, 1].map(lace => new CapsuleGeometry(0.03, 0.2, 4, 8).rotateX(Math.PI / 2).translate(0.11 + lace * 0.07, 0.38 - lace * 0.06, 0)),
      ].map(shape => {
        const plain = shape.index ? shape.toNonIndexed() : shape;
        plain.deleteAttribute("uv");
        return plain;
      });
      const mesh = new Mesh(mergeGeometries(shapes), coat);
      mesh.castShadow = mesh.receiveShadow = true;
      // The sole's ribs, which show when a boot is up.
      const ribs = new Toy();
      for (let rib = 0; rib < 5; rib++) ribs.block(0.07, 0.05, 0.44, leg ? "#1283a3" : "#b3125a", [-HEEL + 0.11 + rib * 0.125, 0.012, 0], 0.02);
      boot.add(mesh, ribs.mesh());
      const bone = () => new Toy().add(new CapsuleGeometry(0.085, BONE - 0.1, 6, 14), PAINT.cream).add(new CylinderGeometry(0.1, 0.1, 0.07, 16), PAINT.wood).mesh();
      const marks = new MeshBasicMaterial({ color, transparent: true, opacity: 0.9 }), ring = new Group();
      const good = new Mesh(new TorusGeometry(0.36, 0.05, 6, 36).rotateX(Math.PI / 2).scale(1, 0.3, 0.75), marks);
      const bar = (turn: number) => blockShape(0.7, 0.03, 0.11, 0.01).rotateY(turn);
      const bad = new Mesh(mergeGeometries([bar(0.7), bar(-0.7)]), marks);
      ring.add(good, bad);
      const pointer = new Mesh(new ConeGeometry(0.22, 0.36, 4).rotateX(Math.PI), marks);
      const made = { boot, paint: coat, thigh: bone(), shin: bone(), knee: new Toy().add(ball(0.115, 0.115, 0.115), PAINT.wood).mesh(), ring, good, bad, marks, pointer };
      this.#legs.push(made);
      this.scene.add(boot, made.thigh, made.shin, made.knee, ring, pointer);
    }

    const star = new Toy();
    for (let i = 0; i < 4; i++) star.add(new SphereGeometry(0.08, 8, 6), PAINT.bulb, [Math.cos(i * Math.PI / 2) * 0.62, 0, Math.sin(i * Math.PI / 2) * 0.62]);
    this.#stars.add(star.mesh({ casts: false, receives: false, material: LIGHTS }));
    this.#beacon = new Mesh(new ConeGeometry(0.34, 0.55, 4).rotateX(Math.PI), glossy(PAINT.lime, 0.6));
    this.scene.add(this.#map, this.#body, this.#stars, this.#confetti, this.#beacon);
  }

  /** Makes the same way as the match, and builds it if it isn't there yet. */
  #build(seed: number, level: number): void {
    const name = `${seed} ${level}`;
    if (name === this.#built) return;
    this.#built = name;
    const trail = this.#trail;
    trail.build(seed, level);
    clearAway(this.#map);
    this.#back = 9;

    const planks = new Toy(), ice = new Toy(), things = new Toy();
    for (let i = 0; i < trail.ice.length; i++) {
      const [left, right, top] = trail.blocks.slice(i * 3, i * 3 + 3) as [number, number, number], long = right - left;
      const slippery = trail.ice[i] === 1, many = slippery ? 1 : Math.max(1, Math.round(long / 1.3)), wide = long / many;
      for (let n = 0; n < many; n++) {
        const x = left + (n + 0.5) * wide, thick = 0.7 + top;
        (slippery ? ice : planks).block(wide - 0.025, thick, DEEP * 2 - (i + n) % 2 * 0.06, PLANKS[(i * 3 + n) % PLANKS.length]!, [x, top - thick / 2, 0], 0.09);
      }
      // What holds it up from below.
      for (const x of long > 3 ? [left + 0.5, right - 0.5] : [(left + right) / 2]) things.block(0.34, 3, 1.3, PAINT.bark, [x, -2.1, 0], 0.08);
      if (slippery) for (const [x, size] of [[left + 0.25, 0.24], [right - 0.3, 0.2], [left + long * 0.6, 0.17]] as const) things.add(new SphereGeometry(size, 12, 8), "#f4fbff", [x, top + 0.02, -DEEP + 0.15]);
    }
    for (let i = 0; i * 2 < trail.hurdles.length; i++) {
      const x = trail.hurdles[i * 2]!, top = trail.hurdles[i * 2 + 1]!, ground = trail.topAt(x);
      things.block(HURDLE * 2, 0.15, 1.9, PAINT.lime, [x, top - 0.075, 0], 0.06);
      for (const side of [-1, 1]) things.block(HURDLE * 2 + 0.08, top - ground - 0.05, 0.26, "#86ad12", [x, (top + ground) / 2 - 0.03, side * 0.86], 0.06);
    }
    this.#flags = trail.flags.slice(1, -1).map(x => {
      const top = trail.topAt(x), coat = glossy("#aab6dd"), cloth = new Mesh(blockShape(0.75, 0.42, 0.06, 0.03).translate(0.4, 0, 0), coat);
      things.add(new CylinderGeometry(0.05, 0.05, 1.9, 12), PAINT.cream, [x, top + 0.95, -DEEP + 0.2]);
      things.add(new SphereGeometry(0.09, 12, 8), PAINT.lime, [x, top + 1.93, -DEEP + 0.2]);
      things.block(1.2, 0.05, 1.3, PAINT.oak, [x, top + 0.005, 0.1], 0.02);
      cloth.position.set(x, top + 0.75, -DEEP + 0.2);
      cloth.castShadow = true;
      return { cloth, paint: coat };
    });
    this.#finish(things, trail.flags.at(-1)!);

    const ground = new Toy(), end = trail.flags.at(-1)! + 6;
    ground.block(end + 50, 1, 30, PAINT.navy, [end / 2, -4, -6], 0.3);
    const clouds = new Toy();
    for (let i = 0, x = -6; x < end + 6; i++, x += 5.2) {
      const z = -4.2 - i % 3 * 0.9, size = 1 + i % 2 * 0.35;
      ground.add(new CylinderGeometry(0.16 * size, 0.22 * size, 2.6 * size, 9), PAINT.bark, [x, -2.4, z]);
      ground.add(new SphereGeometry(0.95 * size, 18, 12), i % 3 ? "#7fa51d" : "#94bb20", [x, -0.8 + i % 2 * 0.5, z]);
      ground.add(new SphereGeometry(0.62 * size, 14, 10), "#a0c52c", [x + 0.75 * size, -1.3 + i % 2 * 0.5, z + 0.3]);
      for (const [dx, dy, r] of [[-0.8, 0, 0.5], [0, 0.2, 0.72], [0.8, 0, 0.48]] as const) {
        clouds.add(new SphereGeometry(r * (0.8 + i % 3 * 0.15), 16, 12), "#2f57ad", [x + 2.4 + dx, 3.9 + i * 1.7 % 2.2 + dy, -6]);
      }
    }
    this.#map.add(planks.mesh({ material: WOODEN }), things.mesh(), ground.mesh(), clouds.mesh({ casts: false, receives: false }), ...this.#flags.map(({ cloth }) => cloth));
    if (trail.ice.includes(1)) this.#map.add(ice.mesh({ material: ICE as Material }));
  }

  /** The mat, and a checkered banner over it. */
  #finish(things: Toy, x: number): void {
    for (let column = 0; column < 6; column++) {
      for (let row = 0; row < 4; row++) things.block(0.39, 0.05, 0.44, (column + row) % 2 ? PAINT.cream : PAINT.slate, [x + (column - 2.5) * 0.4, 0.012, (row - 1.5) * 0.45], 0.01);
      for (let row = 0; row < 2; row++) things.block(0.39, 0.34, 0.1, (column + row) % 2 ? PAINT.cream : PAINT.slate, [x + (column - 2.5) * 0.4, 3.05 + row * 0.345, -DEEP + 0.15], 0.02);
    }
    for (const side of [-1, 1]) {
      things.add(new CylinderGeometry(0.1, 0.12, 3.6, 16), PAINT.lime, [x + side * 1.35, 1.8, -DEEP + 0.15]);
      things.add(new SphereGeometry(0.19, 16, 12), PAINT.bulb, [x + side * 1.35, 3.68, -DEEP + 0.15]);
    }
  }

  show({ round, pushes, now, seconds }: Sight<Robot>): void {
    this.#build(round?.seed ?? 7, round?.level ?? 3);
    const trail = this.#trail, hurdle = trail.hurdles[0] ?? 3;
    // On a card it puts one leg over a hurdle and takes it back.
    const swing = 0.5 - Math.cos(now * 1.7) * 0.5, stand = hurdle - 0.66;
    const feet = round ? [0, 1].map(leg => ({ x: round.footX[leg]!, y: round.footY[leg]!, doing: round.doing[leg]! }))
      : [{ x: stand - 0.1 + swing * 1.2, y: 0.25 + Math.sin(swing * Math.PI * 0.8) * 0.6, doing: LIFTED }, { x: stand, y: 0, doing: DOWN }];
    const at = round ? { x: round.position.x, y: round.position.y } : { x: stand + 0.1, y: HIPS };
    const fell = round && round.fallen > 0 ? (FALL_TICKS - round.fallen) / 60 : -1, down = fell >= 0;
    const pit = down && round!.how === DROPPED, done = round?.done ?? false;
    const wobble = round && !down ? round.wobble : 0;

    // A fall that was guessed wrong is taken back long before its end.
    this.#back = this.#wasDown && !down && this.#lay < FALL_TICKS / 2 ? 0 : this.#back + seconds;
    this.#wasDown = down;
    this.#lay = round?.fallen ?? 0;
    // The body sways after the feet.
    const up = feet.map(({ doing }) => Number(doing !== DOWN));
    const panic = upTo1(wobble * 1.6);
    spring(this.#lean, (up[0]! + up[1]!) * 0.1 - (at.x - (feet[0]!.x + feet[1]!.x) / 2) * 0.35 + Math.sin(now * 17) * panic * 0.3, 90, 7, seconds);
    spring(this.#roll, (up[0]! - up[1]!) * 0.2 + Math.sin(now * 13) * panic * 0.22, 60, 5, seconds);
    spring(this.#squash, 0, 190, 9, seconds);
    feet.forEach(({ doing }, leg) => {
      if (doing === DOWN && this.#feetWere[leg] === COMING_DOWN && !down) this.#squash.speed -= 1.6;
      this.#feetWere[leg] = doing;
    });

    let x = at.x, y = at.y, turn = -this.#lean.at;
    // Onto its nose with a bounce, or down the gap while it waves.
    const dive = down && !pit ? Math.min(1, fell / DIVE) ** 2 : 0, floor = down ? Math.max(0, trail.topAt(at.x)) : 0;
    const bounce = fell > DIVE && !pit ? Math.abs(Math.sin((fell - DIVE) * 13)) * 0.22 * Math.exp(-(fell - DIVE) * 7) : 0;
    if (dive) {
      x += dive * 0.95;
      y = mix(y + Math.sin(dive * Math.PI) * 0.15, floor + ROUND * 0.9, dive) + bounce;
      turn = mix(turn, -Math.PI / 2 - 0.25, dive);
    }
    // The gap is too narrow for it, so it hops off the front of the way, and then down.
    const off = pit ? upTo1(fell / TOPPLE) : 0, front = off * (DEEP + 0.85), late = Math.max(0, fell - TOPPLE * 0.8);
    const sunk = pit ? late * late * 9 - Math.sin(off * Math.PI) * 0.45 : 0;
    y -= sunk;
    if (pit) turn -= fell * 0.7;
    // It comes back from above, and lands with a wobble.
    const drop = this.#back < ARRIVE ? (1 - (this.#back / ARRIVE) ** 2) * 1.5 : 0;
    if (this.#back < ARRIVE) this.#squash.speed = -2.4 * this.#back / ARRIVE;
    const cheer = done ? Math.abs(Math.sin(now * 7)) * 0.35 : 0;
    y += drop + cheer;

    const flat = Math.max(-0.28, Math.min(0.28, this.#squash.at));
    this.#body.position.set(x, y + flat * 0.4, front);
    this.#body.rotation.set(this.#roll.at, 0, turn);
    this.#body.scale.set(1 - flat * 0.5, 1 + flat, 1 - flat * 0.5);
    this.#looks.rotation.y = mix(0.62, 0.12, Math.max(dive, off));
    this.#bob.rotation.set(this.#roll.at * 1.6, 0, this.#lean.at * 2.2 + Math.sin(now * 3) * 0.05);

    const scared = (panic > 0.15 || pit || (down && fell < DIVE) || drop > 0);
    this.#eyes.dizzy.visible = down && !scared;
    this.#eyes.wide.visible = scared;
    this.#eyes.happy.visible = !down && !scared;
    this.#mouths.wide.visible = scared || down;
    this.#mouths.happy.visible = !this.#mouths.wide.visible;

    // Its arms swing with the steps, and turn like a windmill before it falls.
    const ahead = upTo1(0.5 + (feet[1]!.x - feet[0]!.x) * 0.4) - 0.5;
    this.#arms.forEach(({ group, elbow }, i) => {
      const side = i ? 1 : -1, wave = Math.sin(now * 26 + i * 2.4);
      let out = 1.15 + side * ahead * 0.5 + Math.abs(this.#roll.at) * 0.8, along = side * ahead * 1.6;
      if (panic > 0 || pit || drop > 0) {
        const wild = Math.max(panic, Number(pit || drop > 0));
        out = mix(out, 2 + wave * 0.75, wild);
        along = mix(along, Math.cos(now * 26 + i * 2.4) * 0.8, wild);
      }
      if (dive) out = mix(out, 2.5, dive);
      if (done) out = 2.5 + Math.sin(now * 9 + i) * 0.3;
      group.rotation.set(along, 0, side * out);
      elbow.rotation.z = side * (0.35 + (done ? 0.2 : 0));
    });

    const spread = this.#looks.rotation.y;
    this.#legs.forEach((leg, i) => {
      const foot = feet[i]!, side = i ? 1 : -1, by = pushes[i], push = by ? done ? 0 : by.pressed : foot.doing === LIFTED ? 0.6 : 0;
      paint(leg.paint, by && push > 0 ? TEAM_COLORS[i]! : i ? PAINT.cyan : PAINT.pink, 0.1 + push * 0.3);
      const lifted = foot.doing === DOWN ? 0 : 1;
      let bx = foot.x, by2 = foot.y - sunk + drop + (done ? cheer * 0.8 : 0), tip = lifted * Math.min(0.5, (foot.y - Math.max(0, trail.topAt(foot.x))) * 0.5);
      if (pit) {
        bx = mix(bx, x + side * 0.28, off);
        by2 = mix(by2, y - HIPS + 0.3 + Math.sin(now * 22 + i * 3) * 0.2, off);
        tip = Math.sin(now * 22 + i * 3) * 0.5 * off;
      }
      // Lying down, its boots are up behind it and kick.
      if (dive) {
        bx = mix(bx, x - 1 + side * 0.12, dive);
        by2 = mix(by2, floor + 0.75 + Math.sin(now * 20 + i * 3) * 0.16 * upTo1(1.3 - fell), dive);
        tip = mix(tip, -Math.PI * 0.75, dive);
      }
      leg.boot.position.set(bx, by2, front + side * SIDE);
      leg.boot.rotation.z = tip;
      leg.boot.scale.setScalar(1.06 + push * 0.1);
      const cos = Math.cos(turn), sin = Math.sin(turn), hipX = Math.sin(spread) * 0.02, hipY = -HIP;
      const hip = HIP_AT.set(x + hipX * cos - hipY * sin, this.#body.position.y + hipX * sin + hipY * cos, front + side * 0.2);
      const ankle = ANKLE_AT.set(bx - 0.08 * Math.cos(tip) - ANKLE * Math.sin(tip), by2 + ANKLE * Math.cos(tip) - 0.08 * Math.sin(tip), front + side * SIDE);
      this.#bend(leg, hip, ankle, cos, sin);
      this.#mark(leg, round, foot, i);
    });
    const still = !!round && !down && !done && up[0]! + up[1]! === 0;
    this.#waited = still ? this.#waited + seconds : 0;
    const next = feet[0]!.x <= feet[1]!.x ? 0 : 1;
    this.#legs.forEach(({ pointer, boot }, i) => {
      pointer.visible = this.#waited > 0.9 && i === next;
      pointer.position.set(boot.position.x - 0.5, boot.position.y + 0.95 + Math.sin(now * 6) * 0.09, boot.position.z + 0.15);
      pointer.rotation.y = now * 2;
    });

    this.#stars.visible = down && !pit && fell > DIVE;
    this.#stars.position.set(x, y + 0.75, 0);
    this.#stars.rotation.set(0.25, now * 6, 0);

    const reached = round?.progress ?? 0;
    this.#flags.forEach(({ cloth, paint: coat }, i) => {
      const got = i < reached, top = trail.topAt(trail.flags[i + 1]!);
      cloth.position.y += (top + (got ? 1.62 : 0.75) - cloth.position.y) * Math.min(1, seconds * 6);
      cloth.rotation.y = Math.sin(now * 3 + i) * 0.25;
      paint(coat, got ? PAINT.lime : "#aab6dd", got ? 0.25 : 0);
    });
    const goal = trail.flags.at(-1)!;
    this.#beacon.position.set(goal, 2.35 + Math.sin(now * 3) * 0.15, 0);
    this.#beacon.rotation.y = now * 1.5;
    this.#beacon.visible = !!round && !done && goal - at.x > 2.5;

    if (this.#flagged.risen(round, reached)) this.#confetti.burst(trail.flags[reached]!, trail.topAt(trail.flags[reached]!) + 1.8, -0.6, 2.6);
    if (this.#finished.risen(round, Number(done))) this.#confetti.burst(at.x, at.y + 1, 0.6, 6);
    this.#confetti.move(seconds);
    // It is already at the flag when the robot lands there.
    const flag = trail.flags[reached]!, soon = down && round!.fallen < 18;
    this.#look(soon ? { x: flag, y: trail.topAt(flag) + HIPS } : at, seconds, !!round);
  }

  /** Puts the two halves of a leg between the hip and the ankle, with the knee to the front. A leg that is too short grows. */
  #bend({ thigh, shin, knee }: Leg, hip: Vector3, ankle: Vector3, frontX: number, frontY: number): void {
    const far = Math.max(0.05, hip.distanceTo(ankle)), bone = Math.max(BONE, far / 2 + 0.002), out = Math.sqrt(bone * bone - far * far / 4);
    const along = ALONG.copy(ankle).sub(hip).divideScalar(far), front = FRONT.set(frontX, frontY, 0);
    front.addScaledVector(along, -front.dot(along)).normalize();
    knee.position.copy(hip).add(ankle).multiplyScalar(0.5).addScaledVector(front, out);
    for (const [half, from, to] of [[thigh, hip, knee.position], [shin, knee.position, ankle]] as const) {
      half.position.copy(from).add(to).multiplyScalar(0.5);
      half.quaternion.setFromUnitVectors(UP, ALONG.copy(to).sub(from).normalize());
      half.scale.y = bone / BONE;
    }
  }

  /** Shows where a foot in the air would come down now: a ring, or a cross where there is nothing to stand on. */
  #mark({ ring, good, bad, marks }: Leg, round: Robot | undefined, foot: { x: number; doing: number }, leg: number): void {
    marks.color.set(TEAM_COLORS[leg]!);
    ring.visible = !!round && foot.doing !== DOWN && round.fallen === 0;
    if (!ring.visible) return;
    const trail = this.#trail, place = trail.landing(foot.x), fine = place > NOWHERE;
    const slides = fine && trail.ice[trail.blockAt(place)] === 1 ? round!.speed[leg]! / GRIP : 0;
    const x = fine ? trail.reach(place, trail.topAt(place), place + slides) : foot.x, top = trail.topAt(x);
    good.visible = fine;
    bad.visible = !fine;
    if (!fine) marks.color.set(BAD);
    ring.position.set(x + (TOE - HEEL) / 2, (top > NOWHERE ? Math.max(top, fine ? top : trail.under(x)) : 0) + 0.06, leg ? SIDE : -SIDE);
  }

  #look(at: { x: number; y: number }, seconds: number, playing: boolean): void {
    // The camera looks ahead of the robot, whose feet and next steps matter more than what is above it.
    const { width, height, insets, card } = this.#screen;
    const part = playing && Math.abs(at.x - this.#lookX) < 12 ? Math.min(1, seconds * (this.#wasDown || this.#back < 0.6 ? 9 : 4)) : 1;
    this.#lookX += (at.x + (card ? 0.1 : 1.3) - this.#lookX) * part;
    this.#lookY += (at.y - HIPS - this.#lookY) * part;
    const x = this.#lookX, y = this.#lookY + (card ? 1.3 : 1.55);
    aim(this.camera, [x, y, 0], card ? [-0.3, 0.2, 1] : [0.05, 0.26, 1], card ? 4.9 : 6.4, card ? 3.4 : 5.1, width, height, insets);
    this.#lit.sun.position.set(x + 5, 13, 11);
    this.#lit.sun.target.position.set(x, 0, 0);
  }

  fit(width: number, height: number, insets: Insets, card: boolean): void {
    this.scene.background = card ? null : new Color(NIGHT);
    this.#screen = { width, height, insets, card };
  }
}

const UP = new Vector3(0, 1, 0);
// Used again in every frame.
const HIP_AT = new Vector3(), ANKLE_AT = new Vector3(), ALONG = new Vector3(), FRONT = new Vector3();

/** Moves something toward a place as a spring does, in small steps, so that it is as steady at 10 frames a second as at 120. */
function spring(one: { at: number; speed: number }, to: number, pull: number, calm: number, seconds: number): void {
  for (let left = seconds; left > 0; left -= 1 / 120) {
    const step = Math.min(left, 1 / 120);
    one.speed += ((to - one.at) * pull - one.speed * calm) * step;
    one.at += one.speed * step;
  }
}
