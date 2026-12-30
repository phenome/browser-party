import { Events, Match, on, Quat, simulate, Simulated, Vec3 } from "@purrnet/cheetah";

/** Radians per second. */
export const SPIN_SPEED = 0.8;

/** The cube everyone flies around. Its spin comes from the match's clock, so it is the same for everyone. */
export class Cube extends Simulated {
  @on(Events.Started) static build() {
    Cube.spawn({ position: new Vec3(0, 2, 0) });
  }

  @simulate spin() {
    this.rotation = Quat.axisAngle(new Vec3(0.35, 1, 0.2), Match.time * SPIN_SPEED);
  }
}
