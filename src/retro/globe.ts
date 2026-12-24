// Fechamento: os percursos se soltam da grade e se enrolam numa esfera, que fica girando.
// Projeção feita à mão no Canvas 2D (são só linhas), então a página não precisa de biblioteca 3D.

import { STYLE } from '../config';
import { RETRO } from './config';
import type { RetroRun, Shape } from './year';

type Vec = [number, number, number]; // x para a direita, y para cima, z para quem assiste

interface Patch {
  /** pontos no quadrante do mês, em px */
  flat: [number, number][];
  /** os mesmos pontos na esfera de raio 1, antes de girar */
  sphere: Vec[];
  center: Vec;
  flatAlpha: number;
  /** desenho completo, usado enquanto ele ainda está na grade; null nas cópias */
  shape: Shape | null;
  month: number;
  /** a maior corrida do ano, em destaque */
  hero: boolean;
  /** segundos depois do início do fechamento em que ele se solta da grade */
  leaveAt: number;
}

const G = RETRO.globe;
const POINTS = 56; // por percurso: suficiente para o tamanho que ele tem no globo
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** arranca mais rápido que a cúbica, para o movimento aparecer já nos primeiros quadros */
const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) ** 2);

/** Mistura duas cores "#rrggbb". */
function mixColor(a: string, b: string, k: number): string {
  const part = (c: string, i: number) => parseInt(c.slice(i, i + 2), 16);
  return `#${[1, 3, 5].map((i) => Math.round(lerp(part(a, i), part(b, i), k)).toString(16).padStart(2, '0')).join('')}`;
}

function fullPath({ xs, ys }: Shape): Path2D {
  const path = new Path2D();
  path.moveTo(xs[0], ys[0]);
  for (let i = 1; i < xs.length; i++) path.lineTo(xs[i], ys[i]);
  return path;
}

export class Globe {
  private readonly patches: Patch[] = [];

  constructor(
    runs: RetroRun[],
    longest: RetroRun | null,
    flatAlpha: (month: number) => number,
    /** quanto cada mês já estava cinza quando o fechamento começou (0..1) */
    private readonly greyAtStart: (month: number) => number,
  ) {
    const drawn = runs.filter((r): r is RetroRun & { shape: Shape } => !!r.shape);
    if (!drawn.length) return;
    // Ano com poucas corridas: os percursos se repetem até cobrir a esfera.
    const originals = drawn.length;
    for (let i = 0; drawn.length < G.minPatches; i++) drawn.push(drawn[i]);
    const n = drawn.length;
    // Cada percurso cobre um pedaço da esfera, com um pouco de sobreposição entre vizinhos.
    const reach = Math.min(G.maxReach, Math.max(G.minReach, (2 * G.overlap) / Math.sqrt(n)));
    drawn.forEach((run, i) => {
      const { shape, month } = run;
      const hero = i < originals && run === longest;
      const flat = resample(shape, hero ? POINTS * 3 : POINTS);
      // a maior corrida fica onde o giro a traz para a frente; as outras se espalham por igual
      const center = hero ? rotation(-spin(G.heroFrontSec))(FRONT) : fibonacci(i, n);
      this.patches.push({
        flat,
        sphere: wrap(flat, center, hero ? Math.max(reach, G.hero.reach) : reach),
        center,
        // a cópia sai de dentro do original, então começa invisível
        flatAlpha: i < originals ? flatAlpha(month) : 0,
        shape: i < originals ? shape : null,
        month,
        hero,
        leaveAt: (G.staggerSec * (i % originals)) / originals,
      });
    });
  }

  /** `t` = segundos desde o início do fechamento. */
  draw(ctx: CanvasRenderingContext2D, t: number): void {
    const turn = rotation(spin(t));
    this.drawBody(ctx, clamp01((t - 0.4) / 1.2));

    const back = new Path2D();
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = G.lineColor;
    ctx.globalCompositeOperation = 'lighter';
    const fronts: { path: Path2D; alpha: number; width: number; color: string }[] = [];
    const recolor = clamp01(t / G.recolorSec);
    const colorsTo = (target: string) =>
      Array.from({ length: 12 }, (_, m) =>
        mixColor(mixColor(STYLE.routeColor, RETRO.doneLineColor, this.greyAtStart(m)), target, recolor),
      );
    const colors = colorsTo(G.lineColor);
    const heroColors = colorsTo(STYLE.routeColor);
    let hero: { front: Path2D; back: Path2D; m: number; color: string } | null = null;

    for (const p of this.patches) {
      const m = easeInOut(clamp01((t - p.leaveAt) / G.flySec));
      const color = (p.hero ? heroColors : colors)[p.month];
      if (m === 0) {
        if (p.hero) hero = { front: fullPath(p.shape!), back: new Path2D(), m, color };
        else if (p.shape) fronts.push({ path: fullPath(p.shape), alpha: p.flatAlpha, width: RETRO.lineWidth, color });
        continue;
      }
      // redemoinho durante o voo: gira em torno do centro do globo e volta a zero na chegada
      const swirl = Math.sin(Math.PI * m) * 0.7;
      const cos = Math.cos(swirl);
      const sin = Math.sin(swirl);
      const front = new Path2D();
      const behind = p.hero ? new Path2D() : back;
      let px = 0;
      let py = 0;
      let pz = 0;
      let side: 0 | 1 | 2 = 0; // 0 = caneta no ar, 1 = frente, 2 = verso
      for (let i = 0; i < p.flat.length; i++) {
        const [sx, sy, sz] = turn(p.sphere[i]);
        const fx = p.flat[i][0] - G.x;
        const fy = p.flat[i][1] - G.y;
        const x = G.x + lerp(fx * cos - fy * sin, sx * G.radius, m);
        const y = G.y + lerp(fx * sin + fy * cos, -sy * G.radius, m);
        if (i) {
          // no voo a linha inteira aparece; o verso só escurece quando a esfera já está formada
          const now = m > 0.85 && sz + pz < 0 ? 2 : 1;
          const path = now === 1 ? front : behind;
          if (side !== now) path.moveTo(px, py);
          path.lineTo(x, y);
          side = now;
        }
        px = x;
        py = y;
        pz = sz;
      }
      if (p.hero) {
        hero = { front, back: behind, m, color };
        continue;
      }
      const facing = clamp01(turn(p.center)[2]);
      fronts.push({
        path: front,
        alpha: lerp(p.flatAlpha, 0.45 + 0.5 * facing, m),
        width: lerp(RETRO.lineWidth, G.lineWidth, m),
        color,
      });
    }

    ctx.globalAlpha = 0.16;
    ctx.lineWidth = G.lineWidth;
    ctx.stroke(back);
    for (const f of fronts) {
      ctx.globalAlpha = f.alpha;
      ctx.lineWidth = f.width;
      ctx.strokeStyle = f.color;
      ctx.stroke(f.path);
    }
    if (hero) {
      // por cima de tudo, mais grossa e com brilho
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = hero.color;
      ctx.lineWidth = lerp(RETRO.lineWidth, G.hero.lineWidth, hero.m);
      ctx.globalAlpha = 0.22;
      ctx.stroke(hero.back);
      ctx.globalAlpha = 1;
      ctx.stroke(hero.front);
      ctx.globalAlpha = 0.2 * hero.m;
      ctx.lineWidth = G.hero.glowWidth;
      ctx.stroke(hero.front);
    }
    ctx.restore();
  }

  /** Corpo da esfera: dá volume mesmo quando há poucos percursos. */
  private drawBody(ctx: CanvasRenderingContext2D, alpha: number): void {
    if (alpha <= 0) return;
    const { x, y, radius: r } = G;
    ctx.save();
    ctx.globalAlpha = alpha;
    const glow = ctx.createRadialGradient(x, y, r * 0.9, x, y, r * 1.28);
    glow.addColorStop(0, 'rgba(255, 90, 31, 0.28)');
    glow.addColorStop(1, 'rgba(255, 90, 31, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.28, 0, Math.PI * 2);
    ctx.fill();
    const body = ctx.createRadialGradient(x - r * 0.35, y - r * 0.45, r * 0.1, x, y, r * 1.02);
    body.addColorStop(0, '#2b3142');
    body.addColorStop(0.7, '#151a27');
    body.addColorStop(1, '#0b0e17');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** Ângulo do globo: rápido enquanto se forma, depois devagar com a maior corrida de frente. */
function spin(t: number): number {
  const { spinSpeed: fast, slowSpeed: slow, slowFromSec: from, slowDownSec: d } = G;
  if (t <= from) return fast * t;
  const k = Math.min(t - from, d);
  return fast * from + fast * k + ((slow - fast) * k * k) / (2 * d) + slow * Math.max(0, t - from - d);
}

/** Giro em torno de um eixo um pouco inclinado para quem assiste, como um globo de mesa. */
function rotation(angle: number): (v: Vec) => Vec {
  const [ax, ay, az] = AXIS;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return ([x, y, z]) => {
    const d = (ax * x + ay * y + az * z) * (1 - c);
    return [
      x * c + (ay * z - az * y) * s + ax * d,
      y * c + (az * x - ax * z) * s + ay * d,
      z * c + (ax * y - ay * x) * s + az * d,
    ];
  };
}
/** direção de quem assiste, um pouco acima do centro */
const FRONT: Vec = [0, 0.1, Math.sqrt(1 - 0.1 * 0.1)];
const AXIS: Vec = [0, -Math.cos(G.axisTilt), Math.sin(G.axisTilt)];

/** `n` pontos espalhados por igual na esfera. */
function fibonacci(i: number, n: number): Vec {
  const y = 1 - (2 * (i + 0.5)) / n;
  const r = Math.sqrt(1 - y * y);
  const a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(a) * r, y, Math.sin(a) * r];
}

/** Enrola o desenho na esfera em volta de `c`, com `reach` radianos do centro à borda. */
function wrap(flat: [number, number][], c: Vec, reach: number): Vec[] {
  const xs = flat.map((p) => p[0]);
  const ys = flat.map((p) => p[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const half = Math.max(...xs.map((x) => Math.abs(x - mx)), ...ys.map((y) => Math.abs(y - my)));
  // base do plano tangente: "leste" e "norte" em c
  const h = Math.hypot(c[0], c[2]) || 1;
  const east: Vec = [c[2] / h, 0, -c[0] / h];
  const north: Vec = [c[1] * east[2], c[2] * east[0] - c[0] * east[2], -c[1] * east[0]];
  return flat.map(([x, y]) => {
    const u = ((x - mx) / half) * reach;
    const v = ((my - y) / half) * reach;
    const a = Math.hypot(u, v);
    const k = a ? Math.sin(a) / a : 1;
    const cos = Math.cos(a);
    return [0, 1, 2].map((j) => c[j] * cos + (east[j] * u + north[j] * v) * k) as Vec;
  });
}

/** Mesmo desenho com `n` pontos a distâncias iguais. */
function resample({ xs, ys, cum }: Shape, n: number): [number, number][] {
  const length = cum[cum.length - 1];
  const out: [number, number][] = [];
  let i = 1;
  for (let k = 0; k < n; k++) {
    const d = (length * k) / (n - 1);
    while (i < cum.length - 1 && cum[i] < d) i++;
    const seg = cum[i] - cum[i - 1];
    const f = seg ? (d - cum[i - 1]) / seg : 0;
    out.push([lerp(xs[i - 1], xs[i], f), lerp(ys[i - 1], ys[i], f)]);
  }
  return out;
}
