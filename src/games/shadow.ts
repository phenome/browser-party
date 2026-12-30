import {
  Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, MeshLambertNodeMaterial, SphereGeometry,
} from "three/webgpu";
import { color, mix, positionLocal, smoothstep } from "three/tsl";
import picture from "../art/shadow.webp";
import { CLOSE, HOLD_TICKS, PICTURES, Sculpture, SHADOW } from "../sim/shadow.ts";
import { aim, blockShape, Confetti, litScene, NIGHT, PAINT, Toy, type Insets } from "../view/toys.ts";
import type { Game, Sight, View } from "./game.ts";
import { CELL, cells, outline, PICTURE_LIST } from "./pictures.ts";

const WALL_Z = -7.5;
const COLD = new Color("#2f55d8"), WARM = new Color("#f0237f"), DONE = new Color("#7fb800");
/** The blocks are wood and painted plastic, mixed. */
const BLOCKS = [PAINT.wood, PAINT.pink, PAINT.cyan, PAINT.lime, PAINT.wood, PAINT.cyan, PAINT.pink];

/** From 0 when it is a quarter turn off to 1 when it is close enough. */
export const warmth = (off: number) => Math.max(0, Math.min(1, 1 - (off - CLOSE) / 1.3));

export const pictureOf = (round: Sculpture) =>
  PICTURE_LIST[(round.first + (round.cheer > 0 || round.done ? round.progress - 1 : round.progress)) % PICTURES]!;

class ShadowView implements View<Sculpture> {
  // The light shines straight at the wall, so the shadow is as large as the sculpture and exact.
  readonly #lit = litScene(5.4, [0, 0, 14], 2048);
  readonly scene = this.#lit.scene;
  readonly camera = this.#lit.camera;
  readonly #turning = new Group();
  readonly #models = PICTURE_LIST.map(one => {
    const places = cells(one);
    const mesh = new InstancedMesh(blockShape(CELL * 1.02, CELL * 1.02, CELL * 1.02, 0.1), new MeshStandardMaterial({ roughness: 0.6 }), places.length);
    places.forEach(({ x, y, z }, i) => {
      mesh.setMatrixAt(i, new Matrix4().makeTranslation(x, y, z));
      mesh.setColorAt(i, new Color(BLOCKS[i * 5 % BLOCKS.length]!));
    });
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const lines = new Toy();
    for (const { x1, y1, x2, y2 } of outline(one)) {
      lines.block(Math.abs(x2 - x1) + 0.12, Math.abs(y2 - y1) + 0.12, 0.02, "#ffffff", [(x1 + x2) / 2, (y1 + y2) / 2, 0], 0.01);
    }
    const material = new MeshBasicMaterial({ transparent: true, opacity: 0.9 });
    const target = lines.mesh({ casts: false, receives: false, material });
    target.position.z = WALL_Z + 0.06;
    return { mesh, target, material };
  });
  readonly #confetti = new Confetti(0.3, 8);
  readonly #lamp: Mesh;
  #cheered = false;

  constructor() {
    this.#lit.sun.intensity = 3.4;
    this.#lit.sun.shadow.radius = 2;
    // The light makes a warm pool on a navy wall. All of the shadow falls into the pool.
    const wall = new MeshLambertNodeMaterial();
    wall.colorNode = mix(color("#ffdca6"), color("#032268"), smoothstep(4.6, 6.6, positionLocal.xy.length()));
    const pool = new Mesh(blockShape(90, 60, 0.4, 0.1), wall);
    pool.position.set(0, 0, WALL_Z - 0.2);
    pool.receiveShadow = true;
    this.scene.add(pool);
    // The stand is thin and under the sculpture, out of the light's way.
    const lamp = new Toy();
    lamp.add(new CylinderGeometry(1, 1.2, 0.35, 24), PAINT.oak, [0, -5.8, 7]);
    lamp.add(new CylinderGeometry(0.14, 0.14, 4, 10), PAINT.wood, [0, -3.9, 7]);
    lamp.add(new ConeGeometry(1.1, 1.5, 24, 1, true), PAINT.pink, [0, -1.8, 6.8], [Math.PI / 2 - 0.35, 0, 0]);
    lamp.add(new SphereGeometry(0.4, 16, 12), "#fffbe0", [0, -1.6, 6.05]);
    this.#lamp = lamp.mesh({ casts: false });
    this.scene.add(this.#lamp, this.#turning, this.#confetti);
    for (const { mesh, target } of this.#models) {
      this.#turning.add(mesh);
      this.scene.add(target);
    }
  }

  show({ round, now, seconds }: Sight<Sculpture>): void {
    const wanted = round ? pictureOf(round) : PICTURE_LIST[Math.floor(now / 6) % PICTURES]!;
    if (round) {
      const { x, y, z, w } = round.rotation;
      this.#turning.quaternion.set(x, y, z, w);
    } else {
      const away = Math.max(0, Math.cos(now / 6 * Math.PI * 2)); // it turns into the picture, rests, and turns out of it
      this.#turning.rotation.set(away * 0.6, away * 1.5, 0);
    }
    const off = round ? Sculpture.off(round.yaw, round.pitch, round.roll) : Math.hypot(this.#turning.rotation.x, this.#turning.rotation.y);
    const ready = round ? round.cheer > 0 || round.done : false, warm = warmth(off);
    this.#models.forEach(({ mesh, target, material }, i) => {
      mesh.visible = target.visible = PICTURE_LIST[i] === wanted;
      material.color.copy(COLD).lerp(WARM, warm ** 2);
      if (ready) material.color.copy(DONE);
      // From behind the picture is the other way round, and so is what to aim for.
      target.scale.x = round && Math.abs(round.yaw) > Math.PI / 2 ? -1 : 1;
    });
    if (round && !ready && round.held > 0) this.#turning.scale.setScalar(1 + 0.03 * round.held / HOLD_TICKS);
    else this.#turning.scale.setScalar(ready ? 1 + 0.03 * Math.sin(now * 14) * Math.min(1, (round?.cheer ?? 0) / 60) : 1);
    if (ready && !this.#cheered) this.#confetti.burst(0, 0, 3, 7);
    this.#cheered = ready;
    this.#confetti.move(seconds);
  }

  fit(width: number, height: number, insets: Insets, card: boolean): void {
    this.scene.background = card ? null : new Color(NIGHT);
    const wide = width - insets.left - insets.right, tall = height - insets.top - insets.bottom;
    this.#lamp.visible = card || wide > tall;
    // The sculpture stands beside its shadow on a wide screen, and under it on a tall one.
    if (wide > tall) aim(this.camera, [0.2, 0, WALL_Z / 2], [10.5, 2.4, 12], 14, 8.8, width, height, insets);
    else aim(this.camera, [0, 0.1, WALL_Z / 2], [0.6, 10, 12.4], 7.4, 13, width, height, insets);
  }
}

export const shadow: Game<Sculpture> = {
  id: SHADOW,
  name: "Shadow Match",
  goal: "Turn the blocks until their shadow fills the outline",
  controls: [
    { way: "sideways", name: "Turn left and right" }, { way: "forward", name: "Turn up and down" }, { way: "roll", name: "Roll" },
  ],
  picture,
  pictureAlt: "A cloud of wooden, pink, cyan and lime blocks, whose shadow is a heart",
  round: Sculpture,
  view: () => new ShadowView(),
  progress: round => {
    const done = round.cheer > 0 || round.done;
    if (done) return `It's a ${pictureOf(round).name}! ${round.progress} of ${PICTURES}`;
    const warm = warmth(Sculpture.off(round.yaw, round.pitch, round.roll));
    return `${round.held > 0 ? "Hold it there!" : warm > 0.8 ? "Hot" : warm > 0.55 ? "Warmer" : warm > 0.3 ? "Lukewarm" : "Cold"} · ${round.progress} of ${PICTURES}`;
  },
};
