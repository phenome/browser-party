// Draws Mirror Relay.
import {
  CanvasTexture, CircleGeometry, Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial,
  PointLight, SphereGeometry, SRGBColorSpace, TorusGeometry, Vector2, Vector3,
} from "three/webgpu";
import { TEAM_COLORS } from "../seats.ts";
import { DARK_TICKS, FIRST, SECOND, WAKE_TICKS, type Mirrors } from "../sim/mirrors.ts";
import { EDGE_X, EDGE_Z, End, FIRST_HALF, Rays, STEPS } from "../sim/rays.ts";
import { Flare, Light } from "../view/light.ts";
import { aim, blockShape, clearAway, Confetti, glossy, litScene, NIGHT, paint, PAINT, Toy, WOODEN, type Insets } from "../view/toys.ts";
import type { Push, Sight, View } from "./game.ts";
import { Board } from "./mirrors.ts";
import { Rises } from "./rises.ts";

/** How high the light is, and the walls that stop it. */
const HIGH = 1.1, WALL = 1.3;
const WIDE = EDGE_X / STEPS, DEEP = EDGE_Z / STEPS;
const FREE = "#d7def5";
/** Half of the arrows' arc around a mirror, in radians, and how far away it is. */
const ARC = 0.62, AWAY = 1.42;
const ASLEEP = new Color("#4b9a84"), AWAKE = new Color("#b6f01e");
/** Units per second with which the light shoots out of the lamp. */
const SHOT = 34;
const BEADS = 20;
const FOOT = new CylinderGeometry(0.3, 0.36, 0.14, 20);

/** Silver with two streaks of light. */
function silver(): CanvasTexture {
  const canvas = document.createElement("canvas"), size = canvas.width = canvas.height = 128, draw = canvas.getContext("2d")!;
  const sheen = draw.createLinearGradient(0, 0, size, size);
  for (const [at, color] of [[0, "#8fa9d6"], [0.5, "#dfe9fb"], [1, "#7d96c8"]] as const) sheen.addColorStop(at, color);
  draw.fillStyle = sheen;
  draw.fillRect(0, 0, size, size);
  draw.fillStyle = "#ffffffb0";
  for (const [from, wide] of [[30, 20], [62, 8]] as const) {
    draw.beginPath();
    for (const [x, y] of [[from, 0], [from + wide, 0], [from + wide - 44 + 60, size], [from - 44 + 60, size]] as const) draw.lineTo(x, y);
    draw.fill();
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** A crystal with six sides, as wide as 1 to each side of its middle, and one of them to the viewer. */
function gem(): LatheGeometry {
  const shape = new LatheGeometry([[0, -1.25], [0.72, -0.75], [1, 0.3], [0, 1.55]].map(([x, y]) => new Vector2(x, y)), 6);
  shape.rotateY(Math.PI / 6);
  return shape;
}

const smooth = (part: number) => { const t = Math.max(0, Math.min(1, part)); return t * t * (3 - 2 * t); };
/** From 0 to 1 and a bit beyond on the way, like something that pops up. */
const pop = (part: number) => { const t = Math.max(0, Math.min(1, part)) - 1; return 1 + 2.7 * t ** 3 + 1.7 * t ** 2; };

/** A round mirror on its stand, and the arrows that show where its team sends the light. */
class Glass extends Group {
  readonly #turning = new Group();
  readonly #ring: MeshStandardMaterial;
  readonly #arc = new Group();
  readonly #arrows: { mesh: Mesh; material: MeshStandardMaterial; sign: number }[] = [];
  readonly #line: MeshStandardMaterial;

  constructor(readonly color: string, face: MeshBasicMaterial) {
    super();
    const stand = new Toy().add(new CylinderGeometry(0.62, 0.72, 0.2, 28), PAINT.wood, [0, 0.1, 0]);
    stand.add(new CylinderGeometry(0.36, 0.44, 0.16, 24), PAINT.oak, [0, 0.27, 0]);
    this.#ring = glossy(color);
    const ring = new Mesh(new TorusGeometry(1, 0.14, 12, 40), this.#ring), back = new Mesh(new CylinderGeometry(0.97, 0.97, 0.1, 36), this.#ring);
    back.rotation.x = Math.PI / 2;
    back.position.z = -0.02;
    const glass = new Mesh(new CircleGeometry(0.95, 36), face);
    glass.position.z = 0.045;
    ring.castShadow = back.castShadow = true;
    this.#turning.position.y = HIGH;
    this.#turning.add(ring, back, glass);

    // The arc lies in the middle of where the light can go. Its right end is at +x.
    this.#line = glossy(color, 0.1);
    const line = new TorusGeometry(AWAY, 0.05, 8, 24, ARC * 2);
    line.rotateZ(Math.PI / 2 - ARC);
    line.rotateX(-Math.PI / 2);
    this.#arc.add(new Mesh(line, this.#line));
    const head = new ConeGeometry(0.36, 0.62, 3);
    head.rotateZ(-Math.PI / 2); // it points to +x
    for (const sign of [1, -1]) {
      const material = glossy(color), mesh = new Mesh(head, material), turn = sign * (ARC + 0.1);
      mesh.position.set(Math.sin(turn) * AWAY, 0.12, -Math.cos(turn) * AWAY);
      mesh.rotation.y = -turn + (sign > 0 ? 0 : Math.PI);
      mesh.castShadow = true;
      this.#arc.add(mesh);
      this.#arrows.push({ mesh, material, sign });
    }
    this.#arc.position.y = 0.06;
    this.add(stand.mesh(), this.#turning, this.#arc);
  }

  /** `push` is the team's, and `wants` from 0 to 1 how much the mirror calls for light. The arc is turned by `turn`, and
   * `mirrored` if a positive push goes to its left. */
  show(x: number, z: number, size: number, facing: { x: number; y: number }, push: number, wants: number, turn: number, mirrored: boolean, arc: number): void {
    this.position.set(x, 0, z);
    this.#turning.rotation.y = Math.atan2(facing.x, facing.y);
    this.#turning.scale.setScalar(size * (1 + Math.abs(push) * 0.07));
    paint(this.#ring, this.color, 0.1 + Math.abs(push) * 0.45 + wants * 0.45);
    this.#arc.rotation.y = turn;
    this.#arc.scale.setScalar(Math.max(0.001, arc));
    paint(this.#line, this.color, 0.1 + Math.abs(push) * 0.3);
    for (const { mesh, material, sign } of this.#arrows) {
      const by = Math.max(0, (mirrored ? -sign : sign) * push);
      paint(material, this.color, 0.1 + by * 0.9);
      mesh.scale.setScalar(0.85 + by * 0.6);
    }
  }
}

export class MirrorsView implements View<Mirrors> {
  readonly #lit = litScene(9.5, [-5, 15, 7]);
  readonly scene = this.#lit.scene;
  readonly camera = this.#lit.camera;
  readonly #board = new Board();
  /** What belongs to this crystal's board, and what is left of the last one's. */
  #map = new Group();
  #old = new Group();
  /** Where the second mirror and the crystal were before, to go on from there. */
  #before = { x: 0, z: 0, crystal: new Vector3(), size: 1 };
  #at = { x: 0, z: 0, crystal: new Vector3(), size: 1 };

  readonly #silver = new MeshBasicMaterial({ map: silver(), color: "#c9d3ea" });
  readonly #mirrors = [new Glass(TEAM_COLORS[FIRST], this.#silver), new Glass(TEAM_COLORS[SECOND], this.#silver)] as const;
  readonly #lamp: Mesh;
  readonly #flame = new MeshBasicMaterial({ color: PAINT.bulb });
  readonly #light = new Light(HIGH);
  readonly #shine = new Flare("dot", "#ffb84a");
  readonly #warmth = new PointLight("#ffc46b", 0, 6, 1.6);
  readonly #guide: Mesh[] = [];

  readonly #crystal = new Group();
  readonly #gem: Mesh;
  readonly #glass = new MeshStandardMaterial({ roughness: 0.25, flatShading: true, emissive: AWAKE });
  readonly #shut: Mesh;
  readonly #open: Mesh;
  readonly #stand: Mesh;
  readonly #beads = new InstancedMesh(new SphereGeometry(0.085, 10, 8), new MeshBasicMaterial(), BEADS);
  readonly #snores: Mesh[] = [];
  readonly #glow = new Flare("dot", "#8fd21a", true);
  readonly #burst = new Flare("star", "#e9ff9a");
  /** The crystals that are awake stand on the near edge. */
  readonly #row: { foot: Mesh; mesh: Mesh; material: MeshStandardMaterial }[] = [];
  readonly #flyer: Mesh;
  readonly #confetti = new Confetti(0.26, 9);
  readonly #woke = new Rises();
  #since = 9;
  #reach = 0;

  constructor() {
    const floor = new Mesh(new CylinderGeometry(34, 34, 0.4, 48), new MeshLambertMaterial({ color: "#07276e" }));
    floor.position.y = -1.3;
    floor.receiveShadow = true;
    const frame = new Toy(), thick = 0.6;
    frame.block(WIDE * 2 + 0.4, 0.6, DEEP * 2 + 0.4, PAINT.ink, [0, -0.42, 0], 0.1);
    for (const side of [-1, 1]) {
      frame.block(WIDE * 2 + thick * 2, 1.75, thick, PAINT.oak, [0, -0.125, side * (DEEP + thick / 2)], 0.2);
      frame.block(thick, 1.75, DEEP * 2 + 0.3, PAINT.oak, [side * (WIDE + thick / 2), -0.135, 0], 0.2);
    }
    // Tiles of two blues, which the light runs over.
    const across = 7, down = 8, tiles = new InstancedMesh(blockShape(WIDE * 2 / across - 0.04, 0.3, DEEP * 2 / down - 0.04, 0.06), new MeshStandardMaterial({ roughness: 0.7 }), across * down);
    for (let i = 0; i < across * down; i++) {
      const x = i % across, z = Math.floor(i / across);
      tiles.setMatrixAt(i, new Matrix4().makeTranslation((x + 0.5) * WIDE * 2 / across - WIDE, -0.15, (z + 0.5) * DEEP * 2 / down - DEEP));
      tiles.setColorAt(i, new Color((x + z) % 2 ? "#16398a" : "#1b439b"));
    }
    tiles.receiveShadow = true;
    tiles.frustumCulled = false;
    this.scene.add(floor, frame.mesh({ material: WOODEN }), tiles);

    const lamp = new Toy();
    lamp.block(1.3, 0.3, 1.3, PAINT.wood, [0, 0.15, 0]);
    for (const x of [-1, 1]) for (const z of [-1, 1]) lamp.block(0.2, 1.2, 0.2, PAINT.oak, [x * 0.42, 0.9, z * 0.42], 0.05);
    lamp.add(new ConeGeometry(0.86, 0.56, 4), PAINT.wood, [0, 1.84, 0], [0, Math.PI / 4, 0]);
    lamp.block(0.5, 0.2, 0.5, PAINT.oak, [0, 2.06, 0], 0.08);
    lamp.add(new TorusGeometry(0.24, 0.07, 8, 20), PAINT.oak, [0, 2.34, 0]);
    this.#lamp = lamp.mesh();
    this.#lamp.add(new Mesh(blockShape(0.78, 1.16, 0.78, 0.1), this.#flame));
    this.#lamp.children[0]!.position.y = 0.88;
    const shape = gem();
    this.#gem = new Mesh(shape, this.#glass);
    this.#gem.castShadow = true;
    // Its face is on the upper side that looks at the viewer.
    const ink = new MeshBasicMaterial({ vertexColors: true }), shut = new Toy(), open = new Toy();
    for (const side of [-1, 1]) {
      shut.add(new TorusGeometry(0.15, 0.04, 6, 12, Math.PI), PAINT.ink, [side * 0.27, 0.08, 0], [0, 0, Math.PI]);
      open.add(new SphereGeometry(0.15, 14, 10).scale(1, 1.25, 0.5), PAINT.ink, [side * 0.27, 0.06, 0]);
      open.add(new SphereGeometry(0.055, 8, 6), "#ffffff", [side * 0.27 + 0.04, 0.13, 0.07]);
    }
    shut.add(new SphereGeometry(0.06, 8, 6), PAINT.ink, [0, -0.2, 0]);
    open.add(new TorusGeometry(0.14, 0.045, 6, 12, Math.PI), PAINT.ink, [0, -0.14, 0], [0, 0, Math.PI]);
    [this.#shut, this.#open] = [shut, open].map(toy => {
      const mesh = toy.mesh({ casts: false, receives: false, material: ink });
      mesh.position.set(0, 0.66, 0.64);
      mesh.rotation.x = -0.6;
      this.#gem.add(mesh);
      return mesh;
    }) as [Mesh, Mesh];
    const stand = new Toy().add(new CylinderGeometry(0.95, 1.05, 0.16, 32), PAINT.wood, [0, 0.08, 0]);
    stand.add(new CylinderGeometry(0.5, 0.6, 0.2, 24), PAINT.oak, [0, 0.2, 0]);
    this.#stand = stand.mesh();
    for (let i = 0; i < BEADS; i++) {
      const angle = Math.PI - i / BEADS * Math.PI * 2;
      this.#beads.setMatrixAt(i, new Matrix4().makeTranslation(Math.sin(angle) * 0.84, 0.19, Math.cos(angle) * 0.84));
      this.#beads.setColorAt(i, new Color(PAINT.slate));
    }
    this.#beads.frustumCulled = false;
    this.#crystal.add(this.#gem, this.#stand, this.#beads);
    const snore = new Toy().block(0.34, 0.09, 0.08, "#ffffff", [0, 0.16, 0], 0.03).block(0.34, 0.09, 0.08, "#ffffff", [0, -0.16, 0], 0.03);
    snore.add(blockShape(0.4, 0.09, 0.08, 0.03), "#ffffff", [0, 0, 0], [0, 0, 0.82]);
    for (let i = 0; i < 3; i++) this.#snores.push(snore.mesh({ casts: false, receives: false, material: ink }));

    this.#flyer = new Mesh(shape, glossy(AWAKE, 0.7));
    (this.#flyer.material as MeshStandardMaterial).flatShading = true;
    for (let i = 0; i < 7; i++) {
      const dotted = new Mesh(new SphereGeometry(0.1 - i * 0.007, 10, 8), new MeshBasicMaterial({ color: TEAM_COLORS[SECOND], transparent: true, opacity: 0.95 - i * 0.11 }));
      this.#guide.push(dotted);
    }
    this.scene.add(this.#map, this.#old, this.#lamp, ...this.#mirrors, this.#crystal, this.#glow, this.#flyer, ...this.#guide, ...this.#snores,
      this.#light, this.#shine, this.#warmth, this.#burst, this.#confetti);
  }

  /** Builds the walls and what else this board has, if they aren't there yet. */
  #build(seed: number, level: number, nth: number, moves: boolean): void {
    if (!this.#board.build(seed, level, nth)) return;
    const { map } = this.#board;
    clearAway(this.#old);
    [this.#map, this.#old] = [this.#old, this.#map];
    if (!moves) clearAway(this.#old);
    this.#before = { ...this.#at, crystal: this.#at.crystal.clone() };
    this.#at.x = map.second().x;
    this.#at.z = map.second().y;

    const walls = new Toy();
    for (let i = 0; i < map.walls.length; i += 4) {
      const [left, top, right, bottom] = map.walls.slice(i, i + 4).map(edge => edge / STEPS) as [number, number, number, number];
      walls.block(right - left, WALL, bottom - top, i % 8 ? PAINT.oak : PAINT.wood, [(left + right) / 2, WALL / 2 - 0.02, (top + bottom) / 2], 0.14);
    }
    this.#map.add(walls.mesh({ material: WOODEN }));
    if (map.track > 0) {
      const { x, y } = map.crystal(0), long = map.track * 2 / STEPS + 1.5, rails = new Toy();
      for (const side of [-1, 1]) rails.block(0.14, 0.1, long, PAINT.cream, [x + side * 0.42, 0.04, y], 0.04);
      for (const end of [-1, 1]) rails.block(1.1, 0.24, 0.16, PAINT.oak, [x, 0.1, y + end * long / 2], 0.06);
      this.#map.add(rails.mesh());
    }
    if (map.fixed) {
      // It leans back, so that its glass is seen from above.
      const { x, y } = map.third(), leaning = new Group(), long = map.thirdHalf() * 2;
      leaning.add(new Toy().block(long + 0.34, 1.9, 0.16, PAINT.cream, [0, 0, -0.09], 0.08).mesh());
      const glass = new Mesh(new CircleGeometry(1, 4, Math.PI / 4), this.#silver);
      glass.scale.set(long / 2 * Math.SQRT2, 0.78 * Math.SQRT2, 1);
      leaning.add(glass);
      leaning.position.set(x, HIGH, y);
      leaning.rotation.set(0, map.side * Math.PI / 2, 0);
      leaning.rotateX(-0.6);
      this.#map.add(leaning);
    }
    this.#shelve(map.crystals);
    this.#reach = 0;
  }

  /** A place on the near edge for each crystal of the level. */
  #shelve(count: number): void {
    while (this.#row.length < count) {
      const material = glossy(FREE), foot = new Mesh(FOOT, this.#silver), mesh = new Mesh(this.#gem.geometry, material);
      material.flatShading = true;
      mesh.castShadow = true;
      this.scene.add(foot, mesh);
      this.#row.push({ foot, mesh, material });
    }
    this.#row.forEach(({ foot, mesh }, i) => {
      foot.visible = mesh.visible = i < count;
      foot.position.set((i - (count - 1) / 2) * 0.95, 0.8, DEEP + 0.3);
      mesh.position.copy(foot.position).y = 1.16;
    });
  }

  show({ round, pushes, now, seconds }: Sight<Mirrors>): void {
    const dark = !!round && round.cheer > 0 && round.cheer <= DARK_TICKS, celebrates = !!round && (round.done || round.cheer > DARK_TICKS);
    this.#build(round?.seed ?? 11, round?.level ?? 2, round?.board ?? 0, dark);
    const { map, beam } = this.#board, ticks = round?.ticks ?? 0;
    /** How far the change from the last board to this one is. */
    const part = dark ? 1 - round.cheer / DARK_TICKS : 1;
    const sway = Math.max(0, Math.sin(now * 0.8)) * 0.5;
    const first = round ? round.first : map.aimFirst() - sway * 0.6, second = round ? round.second : map.aimSecond() + sway;
    beam.shine(map, first, second, ticks);

    // The old walls sink, the second mirror slides over, and the new walls come up.
    this.#old.position.y = -smooth(part / 0.4) * 2;
    this.#old.visible = part < 0.4;
    this.#map.visible = true;
    this.#map.position.y = -2 * (1 - smooth((part - 0.4) / 0.5));
    const slid = smooth((part - 0.1) / 0.75), x = this.#before.x + (this.#at.x - this.#before.x) * slid, z = this.#before.z + (this.#at.z - this.#before.z) * slid;
    const one = map.first(), two = map.second(), lamp = map.lamp();
    const push = (control: number, way: (by: Push) => number) => pushes[control] && !celebrates ? way(pushes[control]) : 0;
    const wants = round && !dark && !celebrates && !beam.caught ? 0.5 + Math.sin(now * 5) * 0.5 : 0;
    this.#mirrors[FIRST].show(one.x, one.y, FIRST_HALF, Rays.facing(one, lamp, Rays.wayFirst(first)), push(FIRST, by => by.x), 0, 0, false, 1);
    this.#mirrors[SECOND].show(x, z, map.secondHalf, Rays.facing(two, one, Rays.waySecond(second, map.side)), push(SECOND, by => by.y), wants,
      map.side * Math.PI / 2, map.side < 0, dark ? smooth((part - 0.8) / 0.2) : 1);
    this.#lamp.position.set(lamp.x, 0, lamp.y);

    // The light comes on once everything is in its place.
    this.#reach = dark ? 0 : this.#reach + SHOT * seconds;
    this.#flame.color.set(dark ? "#8a6a3a" : "#ffe08a");
    this.#shine.show(lamp.x, 0.95, lamp.y, 3.2 + Math.sin(now * 7) * 0.15, dark ? 0 : 0.6, this.camera);
    const onIt = !dark && beam.end === End.Crystal && beam.caught;
    const end = this.#light.show(beam.points, this.#reach, onIt ? "#c9ff4a" : "#ffb43c", celebrates ? 0.8 : onIt ? 1.4 : 1.9, this.camera, now, seconds);
    this.#warmth.position.set(end.x, HIGH + 0.5, end.z);
    this.#warmth.intensity = dark ? 0 : 9;
    this.#warmth.color.set(onIt ? "#d4ff6a" : "#ffc46b");
    this.#pointAhead(second, !!round && !dark && !celebrates && !beam.caught);

    this.#drawCrystal(map.crystal(ticks), map.crystalSize, {
      charge: celebrates ? 1 : round ? round.held / WAKE_TICKS : onIt ? 0.6 : 0, awake: celebrates, lit: onIt,
      near: beam.caught ? Math.max(0, 1 - beam.near / 2.5) : 0, size: dark ? pop((part - 0.55) / 0.45) : 1, now,
    });
    this.#drawShelf(round, dark ? part : 1, celebrates, now);

    if (this.#woke.risen(round, round?.progress ?? 0)) {
      this.#since = 0;
      this.#confetti.burst(this.#at.crystal.x, 1.8, this.#at.crystal.z, round?.progress === map.crystals ? 7 : 4.5);
    }
    this.#since += seconds;
    const fades = Math.max(0, 1 - this.#since / 0.8);
    this.#burst.show(this.#at.crystal.x, HIGH, this.#at.crystal.z, 3 + (1 - fades ** 3) * 8, fades ** 1.5, this.camera, this.#since * 0.7);
    this.#confetti.move(seconds);
  }

  /** Without light on it, dots show where the second mirror would send it, so that its team can aim already. */
  #pointAhead(second: number, there: boolean): void {
    const { map } = this.#board, from = map.second(), way = Rays.waySecond(second, map.side);
    let free = there;
    this.#guide.forEach((mesh, i) => {
      const far = 1.75 + i * 0.42, x = from.x + way.x * far, z = from.y + way.y * far;
      for (let wall = 0; wall < map.walls.length; wall += 4) {
        const [left, top, right, bottom] = map.walls.slice(wall, wall + 4).map(edge => edge / STEPS) as [number, number, number, number];
        if (x > left && x < right && z > top && z < bottom) free = false;
      }
      mesh.visible = free && Math.abs(x) < WIDE && Math.abs(z) < DEEP;
      mesh.position.set(x, HIGH, z);
    });
  }

  #drawCrystal(at: { x: number; y: number }, half: number, { charge, awake, lit, near, size, now }: { charge: number; awake: boolean; lit: boolean; near: number; size: number; now: number }): void {
    this.#at.crystal.set(at.x, HIGH, at.y);
    this.#at.size = half;
    this.#crystal.position.set(at.x, 0, at.y);
    this.#crystal.scale.setScalar(Math.max(0.001, size));
    const hop = awake ? Math.abs(Math.sin(now * 7)) * 0.35 : 0, shakes = lit && !awake ? Math.sin(now * 38) * 0.05 * charge : 0, breath = awake ? 0 : Math.sin(now * 1.8) * 0.025;
    this.#gem.position.set(shakes, HIGH + hop, 0);
    this.#gem.scale.set(half * (1 - breath), half * (1 + breath * 2), half * (1 - breath));
    this.#gem.rotation.z = awake ? Math.sin(now * 7) * 0.12 : Math.sin(now * 0.9) * 0.06;
    const wide = 0.45 + 0.55 * half / 0.8;
    this.#stand.scale.set(wide, 1, wide);
    this.#beads.scale.set(wide, 1, wide);
    this.#shut.visible = !awake;
    this.#open.visible = awake;
    const bright = Math.max(charge, near * 0.35);
    this.#glass.color.copy(ASLEEP).lerp(AWAKE, bright);
    this.#glass.emissiveIntensity = 0.05 + bright * 0.75;
    for (let i = 0; i < BEADS; i++) this.#beads.setColorAt(i, new Color(i < charge * BEADS ? "#d8ff4a" : PAINT.slate));
    this.#beads.instanceColor!.needsUpdate = true;
    this.#glow.show(at.x, 0.05, at.y, 3 + bright * 2.4, bright * 0.9 * Math.min(1, size), this.camera);
    this.#snores.forEach((mesh, i) => {
      const part = (now * 0.35 + i / 3) % 1;
      mesh.visible = !awake && !lit && size > 0.95;
      mesh.position.set(at.x + 0.55 + part * 0.5 + Math.sin(part * 7) * 0.1, HIGH + 1 + part * 1.3, at.y - 0.3);
      mesh.quaternion.copy(this.camera.quaternion);
      mesh.scale.setScalar(Math.sin(part * Math.PI) * (0.6 + part * 0.7) + 0.001);
    });
  }

  /** Those that are awake are bright. The newest one flies there while the board changes. */
  #drawShelf(round: Mirrors | undefined, part: number, celebrates: boolean, now: number): void {
    const awake = round?.progress ?? 0, flies = part < 0.9 && awake > 0;
    this.#row.forEach(({ mesh, material }, i) => {
      const there = i < awake && !(i === awake - 1 && (flies || celebrates && !round?.done));
      paint(material, there ? AWAKE : "#3c5a9c", there ? 0.55 : 0);
      mesh.scale.setScalar(0.24 * (there ? 1.25 + Math.sin(now * 3 + i) * 0.05 : 1));
      mesh.position.y = 1.16 + (round?.done && there ? Math.abs(Math.sin(now * 7 + i)) * 0.3 : 0);
    });
    const to = this.#row[awake - 1]?.mesh.position;
    this.#flyer.visible = flies && !!to;
    if (!this.#flyer.visible || !to) return;
    const along = smooth(part / 0.9);
    this.#flyer.position.lerpVectors(this.#before.crystal, to, along).y += Math.sin(along * Math.PI) * 2.2;
    this.#flyer.scale.setScalar(this.#before.size + (0.3 - this.#before.size) * along);
    this.#flyer.rotation.y = along * Math.PI * 4;
  }

  fit(width: number, height: number, insets: Insets, card: boolean): void {
    this.scene.background = card ? null : new Color(NIGHT);
    aim(this.camera, [0, 0, 0.5], card ? [2, 11, 8.5] : [0, 13, 8.2], card ? 14.5 : 14.3, card ? 14.6 : 13.9, width, height, insets);
  }
}
