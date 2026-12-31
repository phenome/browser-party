// How a player looks everywhere, by seat: a color and a shape, so that the color is never the only sign.
import { t } from "./words/index.ts";

export interface Seat { readonly name: string; readonly color: string; readonly shape: string }

/** The shapes are SVG paths in a box of 24 by 24. */
export const SEATS: readonly Seat[] = [
  { name: t.seats[0]!, color: "#ff7cbc", shape: "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z" },
  { name: t.seats[1]!, color: "#59edf3", shape: "M12 3l10 18H2z" },
  { name: t.seats[2]!, color: "#ccff59", shape: "M4 4h16v16H4z" },
  { name: t.seats[3]!, color: "#f3f3f3", shape: "M12 2l3 6.6 7.2.8-5.4 4.9 1.5 7.1-6.3-3.6-6.3 3.6 1.5-7.1-5.4-4.9 7.2-.8z" },
  { name: t.seats[4]!, color: "#ffa14a", shape: "M12 1l11 11-11 11L1 12z" },
  { name: t.seats[5]!, color: "#b79bff", shape: "M7 2h10l5 10-5 10H7L2 12z" },
  { name: t.seats[6]!, color: "#ffe14f", shape: "M12 1c4 6 7 9 7 13.5a7 7 0 0 1-14 0C5 10 8 7 12 1z" },
  { name: t.seats[7]!, color: "#ff8a80", shape: "M8.5 2h7v6.5H22v7h-6.5V22h-7v-6.5H2v-7h6.5z" },
];
/** The color of the odd team and of the even one, on what they hold together. */
export const TEAM_COLORS = ["#ff7cbc", "#59edf3"] as const;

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
