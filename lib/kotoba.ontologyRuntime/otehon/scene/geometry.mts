// Metres, right-handed, Y up. Mesh positions are local to the owning object.
export type Vec = readonly [number, number, number];
export type Part = {
  key: string;
  p: Vec;
  s: Vec;
  mat: string;
  rot?: number;
  shape: "box" | "cone" | "cylinder" | "ellipsoid" | "torus" | "curtain";
};
export function check(ok: unknown, what: string): asserts ok {
  if (!ok) throw new Error(what);
}
export function vector(v: Vec) {
  check(
    Array.isArray(v) &&
      v.length === 3 &&
      [v[0], v[1], v[2]].every((x) => Number.isFinite(Math.fround(x)) && typeof x === "number"),
    "invalid vector",
  );
  return v;
}
export function minus(a: Vec, b: Vec): Vec {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function cross([a, b, c]: Vec, [d, e, f]: Vec): Vec {
  return [b * f - c * e, c * d - a * f, a * e - b * d];
}
export function unit(v: Vec): Vec {
  const n = Math.hypot(...v);
  check(n > 1e-12 && Number.isFinite(n), "degenerate axis");
  return [v[0] / n, v[1] / n, v[2] / n];
}
export function geometry(part: Part, phase: number) {
  const [sx, sy, sz] = vector(part.s),
    [px, py, pz] = vector(part.p);
  check(
    Math.min(sx, sy, sz) > 0 && Number.isFinite(part.rot ?? 0) && Number.isFinite(phase),
    "invalid part dimensions or angle",
  );
  const c = Math.cos(part.rot ?? 0),
    s = Math.sin(part.rot ?? 0);
  const local = ([x, y, z]: Vec): Vec => [
    px + x * sx * c + z * sz * s,
    py + y * sy,
    pz - x * sx * s + z * sz * c,
  ];
  const positions: number[] = [],
    normals: number[] = [];
  // Triangle soup preserves hard edges. Skip collapsed pole triangles before normalizing.
  function face(...v: Vec[]) {
    const a = local(v[0]);
    for (let i = 1; i < v.length - 1; i++) {
      const b = local(v[i]),
        d = local(v[i + 1]);
      const normal = cross(minus(b, a), minus(d, a));
      if (Math.hypot(...normal) < 1e-10) continue;
      const n = unit(normal);
      positions.push(...a, ...b, ...d);
      normals.push(...n, ...n, ...n);
    }
  }
  function grid(cols: number, rows: number, point: (i: number, j: number) => Vec, byRow = false) {
    // Preserve the reference tessellation order without swapping tangent directions.
    for (let k = 0; k < cols * rows; k++) {
      const i = byRow ? k % cols : Math.floor(k / rows),
        j = byRow ? Math.floor(k / cols) : k % rows;
      face(point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1));
    }
  }
  const tau = 2 * Math.PI;
  switch (part.shape) {
    case "box": {
      const corners: Vec[] = [
        [-0.5, -0.5, -0.5],
        [0.5, -0.5, -0.5],
        [0.5, 0.5, -0.5],
        [-0.5, 0.5, -0.5],
        [-0.5, -0.5, 0.5],
        [0.5, -0.5, 0.5],
        [0.5, 0.5, 0.5],
        [-0.5, 0.5, 0.5],
      ];
      for (const f of [
        [0, 3, 2, 1],
        [4, 5, 6, 7],
        [0, 4, 7, 3],
        [1, 2, 6, 5],
        [3, 7, 6, 2],
        [0, 1, 5, 4],
      ])
        face(...f.map((i) => corners[i]));
      break;
    }
    case "cone":
    case "cylinder": {
      // Composition v1 uses a truncated cone with a 0.32 top/base diameter ratio.
      const top = part.shape === "cone" ? 0.16 : 0.5;
      const rim = (i: number, y: number, r: number): Vec => [
        r * Math.cos((tau * i) / 16),
        y,
        r * Math.sin((tau * i) / 16),
      ];
      for (let i = 0; i < 16; i++) {
        const a = rim(i, -0.5, 0.5),
          b = rim(i, 0.5, top),
          d = rim(i + 1, 0.5, top),
          e = rim(i + 1, -0.5, 0.5);
        face(a, b, d, e);
        face([0, 0.5, 0], d, b);
        face([0, -0.5, 0], a, e);
      }
      break;
    }
    case "ellipsoid":
      grid(
        14,
        8,
        (i, j) => {
          const a = (tau * i) / 14,
            b = (Math.PI * j) / 8,
            r = 0.5 * Math.sin(b);
          return [r * Math.cos(a), 0.5 * Math.cos(b), r * Math.sin(a)];
        },
        true,
      );
      break;
    case "torus":
      grid(16, 8, (i, j) => {
        const a = (tau * i) / 16,
          b = (tau * j) / 8,
          r = 0.36 + 0.14 * Math.cos(b);
        return [r * Math.cos(a), r * Math.sin(a), 0.5 * Math.sin(b)];
      });
      break;
    case "curtain":
      grid(18, 10, (i, j) => {
        const u = i / 18,
          v = j / 10,
          drift = phase * v * v;
        return [
          u - 0.5 + 0.12 * drift,
          0.5 - v + 0.025 * drift,
          0.5 * Math.sin(4 * tau * u) + 1.5 * drift,
        ];
      });
      break;
    default:
      throw new Error("unsupported geometry");
  }
  check(positions.length > 0 && positions.every((x) => Number.isFinite(Math.fround(x))), "invalid mesh");
  return { positions: positions.map(Math.fround), normals: normals.map(Math.fround) };
}
