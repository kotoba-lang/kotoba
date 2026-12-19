import { check, type Part, type Vec } from "./geometry.mts";
import type { Occurrence } from "./scene.mts";

// Example shape rule. Width changes move legs without stretching their section.
export function chair(
  row: { id: string; widthMm: number; depthMm: number; heightMm: number; seatTopMm: number },
  parentKey = "world",
): Occurrence {
  const { widthMm: w, depthMm: d, heightMm: h, seatTopMm: s } = row,
    t = 40;
  check(
    [w, d, h, s].every(Number.isSafeInteger) && w > 2 * t && d > 2 * t && h > s && s > t,
    "chair dimensions",
  );
  const parts: Part[] = [];
  const metres = ([x, y, z]: Vec): Vec => [x / 1000, y / 1000, z / 1000];
  function box(key: string, p: Vec, size: Vec) {
    parts.push({ shape: "box", key, p: metres(p), s: metres(size), mat: "wood" });
  }
  box("seat", [0, s - t / 2, 0], [w, t, d]);
  box("back", [0, (h + s) / 2, -(d - t) / 2], [w, h - s, t]);
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      box(
        "leg_" + (z < 0 ? "rear" : "front") + "_" + (x < 0 ? "left" : "right"),
        [(x * (w - t)) / 2, (s - t) / 2, (z * (d - t)) / 2],
        [t, s - t, t],
      );
  return {
    id: row.id,
    key: row.id,
    kind: "Chair",
    definitionId: "chair_box_v1",
    parentKey,
    translation: [0, 0, 0],
    parts,
  };
}
