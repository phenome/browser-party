import { Problem } from "../problem.ts";

// Chromium can answer null while it is still starting up, so ask a few times.
async function findAdapter(): Promise<GPUAdapter | undefined> {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise(resolve => setTimeout(resolve, 300));
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (adapter) return adapter;
  }
}

/** Opens the graphics card, or throws a `Problem`. `onProblem` hears what goes wrong with it later. */
export async function openGpu(onProblem: (problem: Problem) => void): Promise<GPUDevice> {
  if (!window.isSecureContext) throw new Problem("This page's address isn't secure, so the browser won't let it draw.\nOpen it over https or on localhost.");
  if (!navigator.gpu) throw new Problem("This browser doesn't support WebGPU, or has it turned off.\nUpdate the browser, or try a recent Chrome, Edge or Safari.");
  const adapter = await findAdapter();
  if (!adapter) throw new Problem("The browser supports WebGPU but found no graphics card it can use.\nCheck that hardware acceleration is on.");
  let device: GPUDevice;
  try {
    device = await adapter.requestDevice();
  } catch (cause) {
    throw new Problem("The browser found a graphics card but couldn't open it.", cause);
  }
  device.lost.then(info => onProblem(new Problem("The connection to the graphics card was lost. Reload to start again.", info)));
  device.addEventListener("uncapturederror", e =>
    onProblem(new Problem("The graphics card rejected a drawing command. The browser console has the details.", e.error)));
  return device;
}
