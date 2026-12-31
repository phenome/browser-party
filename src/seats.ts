// How a player looks everywhere, by seat: a color and a shape, so that the color is never the only sign.
import { t } from "./words/index.ts";

export interface Seat { readonly name: string; readonly color: string; readonly shape: string }

/** The shapes are SVG paths in a box of 24 by 24. */
export const SEATS: readonly Seat[] = [
  { name: t.seats[0]!, color: "#ff7cbc", shape: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z" },
  { name: t.seats[1]!, color: "#59edf3", shape: "M12 3l10 18H2z" },
  { name: t.seats[2]!, color: "#ccff59", shape: "M4 4h16v16H4z" },
  { name: t.seats[3]!, color: "#f3f3f3", shape: "M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1-6.3-3.6-6.3 3.6 1.5-7.1-5.4-4.9 7.2-.8z" },
];

/** A player's badge. */
export function badge(seat: number): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "badge");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", SEATS[seat]!.name);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", SEATS[seat]!.shape);
  path.setAttribute("fill", SEATS[seat]!.color);
  svg.append(path);
  return svg;
}
