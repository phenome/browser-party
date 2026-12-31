// The pictures of Shadow Match. A # is a block of the sculpture. src/sim/shadow.ts counts them.

import type { Words } from "../words/index.ts";

export interface Picture { readonly name: keyof Words["shadow"]["found"]; readonly rows: readonly string[] }

export const PICTURE_LIST: readonly Picture[] = [
  { name: "heart", rows: [
    ".##...##.",
    "####.####",
    "#########",
    "#########",
    ".#######.",
    "..#####..",
    "...###...",
    "....#....",
  ] },
  { name: "fish", rows: [
    "....##....",
    "...####...",
    ".######..#",
    "##.######.",
    "########..",
    ".#######..",
    "...###.##.",
    "....#...##",
  ] },
  { name: "house", rows: [
    "....#..#.",
    "...###.#.",
    "..######.",
    ".#######.",
    "#########",
    ".##.####.",
    ".##.#..#.",
    ".####..#.",
  ] },
  { name: "star", rows: [
    "....##....",
    "....##....",
    "...####...",
    "##########",
    ".########.",
    "..######..",
    "..######..",
    ".###..###.",
    ".#......#.",
  ] },
  { name: "tree", rows: [
    "....#....",
    "...###...",
    "..#####..",
    "...###...",
    "..#####..",
    ".#######.",
    "#########",
    "....#....",
    "....##...",
  ] },
  { name: "cup", rows: [
    ".#..#.....",
    "..#..#....",
    ".#######..",
    ".########.",
    ".#######.#",
    ".#######.#",
    ".########.",
    "..#####...",
    ".#######..",
  ] },
  { name: "cat", rows: [
    "#...#.....",
    "#####.....",
    "#####...##",
    "#####....#",
    ".#######.#",
    ".########.",
    ".#######..",
    ".##...##..",
    ".##...##..",
  ] },
  { name: "rocket", rows: [
    "....#....",
    "...###...",
    "..#####..",
    "..##.##..",
    "..#####..",
    ".#######.",
    "###.#.###",
    "#..###..#",
    "....#....",
  ] },
  { name: "boat", rows: [
    "....#.....",
    "....##....",
    "....####..",
    "....#####.",
    "....#.....",
    ".########.",
    "##########",
    ".########.",
    "..#####...",
  ] },
  { name: "key", rows: [
    ".###.....",
    "#####....",
    "##.######",
    "##.######",
    "#####.#.#",
    ".###..#.#",
    "......#..",
  ] },
  { name: "umbrella", rows: [
    "....#....",
    "..#####..",
    ".#######.",
    "#########",
    "#..#.#..#",
    "....#....",
    "....#..#.",
    "....#..#.",
    "....####.",
  ] },
  { name: "mushroom", rows: [
    "...####...",
    ".########.",
    "####.#####",
    "###..####.",
    "##########",
    "...###....",
    "...####...",
    "...####...",
    "..######..",
  ] },
  { name: "crown", rows: [
    "#...#...#",
    "##..#..##",
    "##.###.##",
    "#########",
    "#########",
    "##.#.#.##",
    "#########",
  ] },
  { name: "anchor", rows: [
    "...###...",
    "...#.#...",
    "...###...",
    ".#######.",
    "....#....",
    "#...#....",
    "##..#...#",
    ".######..",
    "...###...",
  ] },
  { name: "duck", rows: [
    "..###.....",
    ".####.....",
    "######....",
    "..###....#",
    "..###..###",
    ".#########",
    ".#########",
    "..#######.",
    "....###...",
  ] },
  { name: "moon", rows: [
    "..#####..",
    ".####....",
    "####.....",
    "###...#..",
    "###......",
    "####.....",
    ".#####..#",
    "..######.",
    "....##...",
  ] },
  { name: "flower", rows: [
    "..##.##..",
    ".###.###.",
    "..#####..",
    ".###.###.",
    "..##.##..",
    "....#....",
    ".##.#....",
    "..###....",
    "....#....",
  ] },
  { name: "ghost", rows: [
    "..#####..",
    ".#######.",
    "##.##.###",
    "##.##.###",
    "#########",
    "#########",
    "#########",
    "##.###.##",
    "#...#...#",
  ] },
  { name: "car", rows: [
    "...#####..",
    "..##.#.##.",
    ".##..#..#.",
    "##########",
    "##########",
    "#..####..#",
    ".##....##.",
  ] },
  { name: "robot", rows: [
    "....#....",
    "....#....",
    ".#######.",
    ".#.###.#.",
    ".#######.",
    "..#...#.#",
    "#########",
    "#.#####..",
    "..##.##..",
  ] },
];

/** The side of a block, and how far from the middle blocks are pushed along the light. */
export const CELL = 0.62;
export const DEPTH = 2.3;

export interface Cell { readonly x: number; readonly y: number; readonly z: number }

/** Where each block of the sculpture is. Seen along z they are the picture, and from anywhere else a cloud. */
export function cells(picture: Picture): Cell[] {
  const found: Cell[] = [], height = picture.rows.length;
  picture.rows.forEach((row, y) => [...row].forEach((mark, x) => {
    if (mark !== "#") return;
    const mixed = Math.sin((x + 1) * 12.9898 + (y + 1) * 78.233) * 43758.5453;
    found.push({
      x: (x - (row.length - 1) / 2) * CELL, y: ((height - 1) / 2 - y) * CELL,
      z: ((mixed - Math.floor(mixed)) * 2 - 1) * DEPTH,
    });
  }));
  return found;
}

/** The lines around a picture, each from one corner to the next, in blocks. */
export function outline(picture: Picture): { x1: number; y1: number; x2: number; y2: number }[] {
  const { rows } = picture, height = rows.length, width = rows[0]!.length;
  const full = (x: number, y: number) => rows[y]?.[x] === "#";
  const place = (x: number, y: number) => ({ x: (x - width / 2) * CELL, y: (height / 2 - y) * CELL });
  const lines: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (let y = 0; y <= height; y++) for (let x = 0; x <= width; x++) {
    const corner = place(x, y), right = place(x + 1, y), down = place(x, y + 1);
    if (full(x, y) !== full(x, y - 1)) lines.push({ x1: corner.x, y1: corner.y, x2: right.x, y2: right.y });
    if (full(x, y) !== full(x - 1, y)) lines.push({ x1: corner.x, y1: corner.y, x2: down.x, y2: down.y });
  }
  return lines;
}
