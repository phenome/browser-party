// Short quiet sounds, made here. The browser keeps them silent until the player first touches the page.

type Note = readonly [pitch: number, at: number, length: number];
const TUNES = {
  vote: [[520, 0, 0.09]],
  hop: [[380, 0, 0.05]],
  start: [[392, 0, 0.1], [523, 0.1, 0.1], [659, 0.2, 0.18]],
  setback: [[220, 0, 0.12], [150, 0.1, 0.22]],
  progress: [[587, 0, 0.09], [784, 0.09, 0.16]],
  finish: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.35]],
} satisfies Record<string, readonly Note[]>;

const KEPT = "sound-off";
let audio: AudioContext | undefined;
let off = false;
try { off = localStorage.getItem(KEPT) === "1"; } catch { /* storage isn't allowed: it starts on */ }

export const isMuted = () => off;
export function mute(on: boolean): void {
  off = on;
  try { localStorage.setItem(KEPT, on ? "1" : "0"); } catch { /* the choice lasts as long as the page */ }
}

addEventListener("click", () => {
  if (!off) void (audio ??= new AudioContext()).resume().catch(() => {});
}, true);

export function sound(tune: keyof typeof TUNES): void {
  if (off || audio?.state !== "running") return;
  for (const [pitch, at, length] of TUNES[tune]) {
    const start = audio.currentTime + at, tone = audio.createOscillator(), volume = audio.createGain();
    tone.type = "triangle";
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.07, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + length);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + length);
  }
}
