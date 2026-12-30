import { Events, Match, noPlayer, on, Quat, simulate, Simulated, Vec3, type f32, type i32, type PlayerID } from "@purrnet/cheetah";
import { Controls } from "./controls.ts";

/** Units per second. */
export const WALK_SPEED = 5;
export const FAST_SPEED = 15;
/** Just short of straight up, where the camera's right-hand direction would be undefined. */
export const MAX_PITCH = 1.55;
/** Keeps players above the floor. */
export const MIN_HEIGHT = 0.3;

/** One player in the match. `position` is their eye. */
export class Player extends Simulated {
  /** Picks the starting place and the color. No two players in a match share one. */
  seat: i32 = 0;

  /** Who has each seat. */
  static seats: PlayerID[] = [];

  @on(Events.PlayerJoined) static join(e: Events.PlayerJoined) {
    let seat: i32 = 0;
    while (seat < Player.seats.length && Player.seats[seat] !== noPlayer) seat++;
    if (seat === Player.seats.length) Player.seats.push(e.player);
    else Player.seats[seat] = e.player;
    Player.spawn({ seat, position: Player.start(seat), owner: e.player });
  }

  @on(Events.PlayerLeft) static leave(e: Events.PlayerLeft) {
    for (const player of Player.findAll()) {
      if (player.owner !== e.player) continue;
      Player.seats[player.seat] = noPlayer;
      player.destroy();
    }
  }

  @simulate fly(controls: Controls) {
    this.rotation = Player.look(controls.yaw, controls.pitch);
    this.position = Player.move(
      this.position, this.rotation, controls.forward, controls.right, controls.up, controls.fast, Match.deltaTime);
  }

  /** Places around the cube from which the others are in view. */
  static start(seat: i32): Vec3 {
    if (seat === 1) return new Vec3(-7, 3.5, -4);
    if (seat === 2) return new Vec3(1, 3.5, -8);
    if (seat === 3) return new Vec3(-8, 3.5, 1);
    return new Vec3(4, 3.5, 7);
  }

  static look(yaw: f32, pitch: f32): Quat {
    const limited = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch));
    return Quat.axisAngle(Vec3.up, -yaw).mul(Quat.axisAngle(Vec3.right, limited));
  }

  /** Where a player at `from` is after `dt` seconds. A stick pushed halfway gives half the speed, and nothing more than all of it. */
  static move(from: Vec3, look: Quat, forward: f32, right: f32, up: f32, fast: boolean, dt: f32): Vec3 {
    const wish = look.rotate(new Vec3(right, 0, -forward)).add(new Vec3(0, up, 0));
    const speed = fast ? FAST_SPEED : WALK_SPEED;
    const amount = Math.min(1, new Vec3(right, up, forward).length());
    const to = from.add(wish.normalized().scale(speed * amount * dt));
    return new Vec3(to.x, Math.max(MIN_HEIGHT, to.y), to.z);
  }
}
