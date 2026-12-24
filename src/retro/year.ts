// Do histórico do ano para tudo o que o vídeo precisa: percursos já em px, linha do tempo e totais.

import type { YearRun } from '../strava/client';
import { decodePolyline } from '../strava/polyline';
import { RETRO } from './config';

/** Desenho de um percurso em px do vídeo, com a distância acumulada em cada ponto. */
export interface Shape {
  xs: number[];
  ys: number[];
  cum: number[];
}

export interface RetroRun {
  /** 0 = janeiro */
  month: number;
  day: number;
  distance: number;
  /** null = sem GPS (esteira): soma no contador, mas não tem desenho */
  shape: Shape | null;
  /** quando começa a ser desenhado, em segundos de vídeo */
  start: number;
}

export interface RetroYear {
  year: number;
  /** ordem cronológica */
  runs: RetroRun[];
  /** corridas com desenho por mês (define a transparência das linhas) */
  shapesPerMonth: number[];
  /**
   * Início de cada mês e fim da sua última corrida, em segundos. Os meses se sobrepõem de
   * propósito: o seguinte começa enquanto o anterior ainda termina.
   */
  monthStart: number[];
  monthEnd: number[];
  /** quanto demora para desenhar um percurso, em segundos */
  drawSec: number;
  outroStart: number;
  durationSec: number;
  /** a mais longa entre as que têm desenho: é a que fica laranja no globo */
  longest: RetroRun | null;
  totals: { distance: number; movingTime: number; elevationGain: number };
}

export function cellRect(month: number) {
  const { left, right, top, bottom, cols, rows } = RETRO.grid;
  const w = (right - left) / cols;
  const h = (bottom - top) / rows;
  return { x: left + (month % cols) * w, y: top + Math.floor(month / cols) * h, w, h };
}

export function buildYear(year: number, source: YearRun[]): RetroYear {
  const perMonth = Array.from({ length: 12 }, () => 0);
  const shapesPerMonth = Array.from({ length: 12 }, () => 0);
  const runs: RetroRun[] = source.map((r) => {
    // a data local do Strava vem como "2026-03-01T06:10:00Z": lê o texto, sem converter fuso
    const month = Number(r.startDateLocal.slice(5, 7)) - 1;
    const shape = r.polyline ? toShape(decodePolyline(r.polyline), month) : null;
    perMonth[month]++;
    if (shape) shapesPerMonth[month]++;
    return { month, day: Number(r.startDateLocal.slice(8, 10)), distance: r.distance, shape, start: 0 };
  });

  const { baseSec, perSqrtRunSec, minSec, maxSec } = RETRO.fill;
  const fillSec = Math.min(maxSec, Math.max(minSec, baseSec + perSqrtRunSec * Math.sqrt(runs.length)));
  const drawSec = Math.min(RETRO.drawSec.max, Math.max(RETRO.drawSec.min, (fillSec / Math.max(1, runs.length)) * 1.5));

  // Meses com mais corridas ganham mais tempo, mas não na mesma proporção.
  // Meses vazios antes da primeira corrida ou depois da última não gastam tempo: o vídeo abre já
  // desenhando e emenda direto no fechamento.
  const firstMonth = perMonth.findIndex((n) => n > 0);
  const lastMonth = runs.at(-1)?.month ?? 11;
  const weights = perMonth.map((n, m) => (n ? 0.8 + Math.sqrt(n) : m > firstMonth && m <= lastMonth ? 0.6 : 0));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const slotsSec = fillSec - drawSec;
  const monthStart: number[] = [];
  const monthEnd: number[] = [];
  let t = -RETRO.prerollSec;
  for (let m = 0; m < 12; m++) {
    monthStart.push(t);
    const slot = (weights[m] / totalWeight) * slotsSec;
    let k = 0;
    let end = t + slot;
    for (const r of runs) {
      if (r.month !== m) continue;
      r.start = t + (slot * k++) / perMonth[m];
      end = r.start + drawSec;
    }
    monthEnd.push(end);
    t += slot;
  }

  // exatamente quando a última corrida termina de ser desenhada
  const outroStart = Math.max(0, ...runs.map((r) => r.start + drawSec));
  return {
    year,
    runs,
    shapesPerMonth,
    monthStart,
    monthEnd,
    drawSec,
    outroStart,
    durationSec: outroStart + RETRO.outroSec,
    longest: runs.reduce<RetroRun | null>(
      (best, r) => (r.shape && r.distance > (best?.distance ?? -1) ? r : best),
      null,
    ),
    totals: {
      distance: sum(source, (r) => r.distance),
      movingTime: sum(source, (r) => r.movingTime),
      elevationGain: sum(source, (r) => r.elevationGain),
    },
  };
}

/** Amplia o percurso até caber no quadrante do mês, centrado e sem distorcer. */
function toShape(points: [number, number][], month: number): Shape | null {
  if (points.length < 2) return null;
  const k = Math.cos((points[0][0] * Math.PI) / 180); // longitude encolhe com a latitude
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [lat, lon] of points) {
    minX = Math.min(minX, lon * k);
    maxX = Math.max(maxX, lon * k);
    minY = Math.min(minY, -lat);
    maxY = Math.max(maxY, -lat);
  }
  const cell = cellRect(month);
  const { cellPad } = RETRO;
  const boxW = cell.w - 2 * cellPad.x;
  const boxH = cell.h - cellPad.top - cellPad.bottom;
  const scale = Math.min(boxW / (maxX - minX), boxH / (maxY - minY));
  if (!Number.isFinite(scale)) return null; // todos os pontos no mesmo lugar
  const offX = cell.x + cell.w / 2 - ((minX + maxX) / 2) * scale;
  const offY = cell.y + cellPad.top + boxH / 2 - ((minY + maxY) / 2) * scale;

  const shape: Shape = { xs: [], ys: [], cum: [] };
  let dist = 0;
  points.forEach(([lat, lon], i) => {
    const x = offX + lon * k * scale;
    const y = offY - lat * scale;
    const n = shape.xs.length;
    if (n) {
      const step = Math.hypot(x - shape.xs[n - 1], y - shape.ys[n - 1]);
      if (step < 1.5 && i < points.length - 1) return; // detalhe menor que a espessura da linha
      dist += step;
    }
    shape.xs.push(x);
    shape.ys.push(y);
    shape.cum.push(dist);
  });
  return shape;
}

const sum = <T>(list: T[], pick: (item: T) => number) => list.reduce((acc, item) => acc + pick(item), 0);
