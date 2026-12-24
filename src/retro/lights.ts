// As luzinhas que desenham os percursos. Cada uma é contínua: termina um percurso, voa até o começo
// do próximo (no mesmo mês ou no seguinte) e segue desenhando. Várias correm ao mesmo tempo.

import { RETRO } from './config';
import type { RetroRun, Shape } from './year';

type Point = [number, number];

/** Trecho de uma luz: um percurso desenhado entre `start` e `end` (segundos de vídeo). */
interface Leg {
  shape: Shape;
  start: number;
  end: number;
}

export type Light = Leg[];

/** Distribui os percursos (em ordem de início) entre as luzes, criando uma nova só quando falta. */
export function buildLights(runs: RetroRun[], drawSec: number): Light[] {
  const lights: Light[] = [];
  const freeAt = (l: Light) => l[l.length - 1].end;
  for (const { shape, start } of runs) {
    if (!shape) continue;
    // a que terminou por último, desde que dê tempo de voar até aqui
    let next: Light | null = null;
    for (const l of lights) {
      if (freeAt(l) + RETRO.light.minFlightSec <= start && (!next || freeAt(l) > freeAt(next))) next = l;
    }
    // parada há muito tempo, só volta se não houver nenhuma outra em movimento
    const othersBusy = lights.some((l) => freeAt(l) > start);
    if (next && othersBusy && start - freeAt(next) > RETRO.light.maxWaitSec) next = null;
    if (!next) lights.push((next = []));
    next.push({ shape, start, end: start + drawSec });
  }
  return lights;
}

/** Onde a luz está no instante `t`, ou null se ainda não nasceu. */
export function lightAt(light: Light, t: number): Point | null {
  if (t < light[0].start) return null;
  let i = 0;
  while (i + 1 < light.length && light[i + 1].start <= t) i++;
  const leg = light[i];
  if (t <= leg.end || i + 1 === light.length) {
    return pointOn(leg.shape, Math.min(1, (t - leg.start) / (leg.end - leg.start)));
  }
  const to = light[i + 1];
  const flight = Math.min(to.start - leg.end, RETRO.light.maxFlightSec);
  const u = (t - (to.start - flight)) / flight;
  return u <= 0 ? pointOn(leg.shape, 1) : flightPoint(leg.shape, to.shape, u);
}

/** 1 enquanto corre; apaga depois do último percurso. */
export function lightAlpha(light: Light, t: number): number {
  const bornFor = (t - light[0].start) / 0.1;
  const restFor = (t - light[light.length - 1].end) / RETRO.settleSec;
  return Math.max(0, Math.min(1, bornFor, 1 - restFor));
}

/** Curva que sai na direção em que a luz vinha e chega já na direção do próximo percurso. */
function flightPoint(from: Shape, to: Shape, u: number): Point {
  const a = pointOn(from, 1);
  const d = pointOn(to, 0);
  const reach = Math.hypot(d[0] - a[0], d[1] - a[1]) * 0.35;
  const out = direction(pointOn(from, 0.95), a);
  const into = direction(d, pointOn(to, 0.05));
  const v = 1 - u;
  const mix = (k: 0 | 1) =>
    v ** 3 * a[k] +
    3 * v * v * u * (a[k] + out[k] * reach) +
    3 * v * u * u * (d[k] - into[k] * reach) +
    u ** 3 * d[k];
  return [mix(0), mix(1)];
}

function direction(a: Point, b: Point): Point {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
}

function pointOn({ xs, ys, cum }: Shape, p: number): Point {
  const dist = cum[cum.length - 1] * p;
  let lo = 1;
  let hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] < dist) lo = mid + 1;
    else hi = mid;
  }
  const seg = cum[lo] - cum[lo - 1];
  const f = seg ? (dist - cum[lo - 1]) / seg : 0;
  return [xs[lo - 1] + (xs[lo] - xs[lo - 1]) * f, ys[lo - 1] + (ys[lo] - ys[lo - 1]) * f];
}
