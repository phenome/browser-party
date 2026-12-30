// Keeps the screen on during a round, since a player who tilts never touches it. Without it the game goes on as well.

let wanted = false;
let lock: WakeLockSentinel | undefined;

async function hold(): Promise<void> {
  if (!wanted || lock || document.visibilityState !== "visible") return;
  try {
    const got = await navigator.wakeLock?.request("screen");
    if (!got) return;
    if (!wanted) return void got.release();
    lock = got;
    got.addEventListener("release", () => { if (lock === got) lock = undefined; }); // the browser does this to a hidden page
  } catch (e) {
    console.debug("The screen may turn off:", e); // low battery, or not allowed
  }
}
document.addEventListener("visibilitychange", () => void hold());

export function keepAwake(on: boolean): void {
  wanted = on;
  if (on) return void hold();
  void lock?.release();
  lock = undefined;
}
