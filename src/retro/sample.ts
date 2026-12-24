import type { YearRun } from '../strava/client';

/** Ano inventado para o botão "ver um exemplo": voltas, bate-e-voltas e trajetos soltos. */
export function sampleYear(year: number): YearRun[] {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const perMonth = [6, 8, 11, 12, 14, 9, 13, 15, 16, 12, 10, 8];
  const runs: YearRun[] = [];
  perMonth.forEach((n, m) => {
    for (let i = 0; i < n; i++) {
      const day = 1 + Math.floor((i * 27) / n);
      const distance = 4000 + rnd() * 8000 + (i % 4 === 3 ? 8000 : 0);
      runs.push({
        id: m * 100 + i,
        startDateLocal: `${year}-${String(m + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}T06:30:00Z`,
        distance,
        movingTime: distance * (0.31 + rnd() * 0.06),
        elevationGain: distance * rnd() * 0.012,
        polyline: rnd() < 0.05 ? null : encode(randomRoute(rnd)),
      });
    }
  });
  return runs;
}

function randomRoute(rnd: () => number): [number, number][] {
  const closed = rnd() < 0.65;
  const stretch = 0.45 + rnd() * 0.55;
  const tilt = rnd() * Math.PI;
  const waves = [2, 3, 5, 9].map((f) => ({ f, a: (rnd() * 0.55) / f, ph: rnd() * 7 }));
  const points: [number, number][] = [];
  for (let i = 0; i <= 120; i++) {
    const u = i / 120;
    let x: number;
    let y: number;
    const wobble = waves.reduce((s, w) => s + w.a * Math.sin(w.f * u * Math.PI * 2 + w.ph), 0);
    if (closed) {
      const r = 1 + wobble;
      x = r * Math.cos(u * Math.PI * 2);
      y = r * Math.sin(u * Math.PI * 2) * stretch;
    } else {
      x = u * 2.4 - 1.2;
      y = wobble * 1.2;
    }
    points.push([
      -22.97 + 0.01 * (x * Math.sin(tilt) + y * Math.cos(tilt)),
      -43.2 + 0.01 * (x * Math.cos(tilt) - y * Math.sin(tilt)),
    ]);
  }
  return points;
}

function encode(points: [number, number][]): string {
  let out = '';
  let prev = [0, 0];
  for (const p of points) {
    const cur = p.map((v) => Math.round(v * 1e5));
    for (const axis of [0, 1]) {
      const d = cur[axis] - prev[axis];
      let v = d < 0 ? ~(d << 1) : d << 1;
      while (v >= 0x20) {
        out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
        v >>= 5;
      }
      out += String.fromCharCode(v + 63);
    }
    prev = cur;
  }
  return out;
}
