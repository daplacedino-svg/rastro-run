// Desenha a retrospectiva: 12 meses, os percursos se empilhando em cada um e o contador do ano.
// Cada quadro depende só do seu número, então a prévia e o vídeo mostram a mesma coisa.

import { STYLE, VIDEO, WATERMARK } from '../config';
import { drawBrand, drawConfetti } from '../overlay/hud';
import type { RunnerSprites } from '../overlay/runner';
import type { FrameSource } from '../render/frame-source';
import { RETRO } from './config';
import { Globe } from './globe';
import { buildLights, lightAlpha, lightAt, type Light } from './lights';
import { cellRect, type RetroRun, type RetroYear, type Shape } from './year';

const MONTHS = [
  'Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho',
  'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro',
];

const W = VIDEO.width;
const H = VIDEO.height;
const km1 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const int = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export class RetroRenderer implements FrameSource {
  readonly total: number;
  private readonly ctx: CanvasRenderingContext2D;
  /** percursos já prontos, para não redesenhar centenas de linhas por quadro */
  private readonly orange = createLayer();
  private readonly grey = createLayer();
  private settled = 0;
  private readonly lights: Light[];
  private readonly globe: Globe;

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly data: RetroYear,
    private readonly sprites: RunnerSprites,
  ) {
    canvas.width = W;
    canvas.height = H;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.lights = buildLights(data.runs, data.drawSec);
    this.globe = new Globe(
      data.runs,
      data.longest,
      (month) => this.runAlpha(month),
      (month) => this.greyness(month, data.outroStart),
    );
    this.total = Math.round(data.durationSec * VIDEO.fps);
  }

  renderExact(i: number): void {
    this.draw(i / VIDEO.fps);
  }

  renderFast(i: number): void {
    this.draw(i / VIDEO.fps);
  }

  private draw(t: number): void {
    const { ctx, data } = this;
    ctx.globalAlpha = 1;
    ctx.fillStyle = RETRO.bg;
    ctx.fillRect(0, 0, W, H);

    this.drawLabels(t);
    this.drawRuns(t);
    this.drawHeader();
    this.drawCounter(t);
    this.drawHeroCaption(t - data.outroStart);

    drawConfetti(ctx, W / 2, RETRO.counter.baseline - 90, t - data.outroStart);
  }

  private drawHeader(): void {
    const { ctx } = this;
    const y = H * WATERMARK.topFraction + WATERMARK.sizePx;
    ctx.save();
    ctx.globalAlpha = WATERMARK.opacity;
    drawBrand(ctx, WATERMARK.x, y, WATERMARK.sizePx);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${WATERMARK.sizePx - 6}px ${STYLE.font}`;
    ctx.fillText(`Retrospectiva ${this.data.year}`, W - WATERMARK.x, y);
    ctx.restore();
  }

  /** 0 = mês laranja (em andamento), 1 = cinza (já passou) */
  private greyness(month: number, t: number): number {
    return clamp01((t - this.data.monthEnd[month]) / RETRO.greySec);
  }

  private drawLabels(t: number): void {
    const { ctx, data } = this;
    const reveal = 1 - clamp01((t - data.outroStart) / 0.4); // saem quando o globo começa a se formar
    if (reveal <= 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = `700 ${RETRO.labelSize}px ${STYLE.font}`;
    for (let m = 0; m < 12; m++) {
      const cell = cellRect(m);
      const started = t >= data.monthStart[m] && data.monthEnd[m] > data.monthStart[m];
      const grey = this.greyness(m, t);
      const write = (color: string, alpha: number) => {
        if (alpha <= 0) return;
        ctx.globalAlpha = reveal * alpha;
        ctx.fillStyle = color;
        ctx.fillText(MONTHS[m], cell.x + cell.w / 2, cell.y + 4);
      };
      if (started) {
        write(RETRO.doneColor, grey);
        write(STYLE.routeColor, 1 - grey);
      } else {
        write('#ffffff', 0.25); // mês que ainda não chegou
      }
    }
    ctx.restore();
  }

  private drawRuns(t: number): void {
    const { ctx, data } = this;
    const { runs, drawSec } = data;
    const outro = t - data.outroStart;
    if (outro >= 0) {
      this.globe.draw(ctx, outro);
      this.drawLights(t); // a última luz ainda está se apagando
      return;
    }
    const doneAt = (r: RetroRun) => r.start + drawSec;

    // Camada dos prontos: só acrescenta; se a prévia voltou no tempo, refaz do zero.
    let count = 0;
    while (count < runs.length && doneAt(runs[count]) <= t) count++;
    if (count < this.settled) {
      this.orange.clearRect(0, 0, W, H);
      this.grey.clearRect(0, 0, W, H);
      this.settled = 0;
    }
    for (; this.settled < count; this.settled++) {
      this.strokeRun(this.orange, runs[this.settled], 1, STYLE.routeColor);
      this.strokeRun(this.grey, runs[this.settled], 1, RETRO.doneLineColor);
    }
    // cada mês mistura as duas versões conforme vai ficando cinza
    for (let m = 0; m < 12; m++) {
      const { x, y, w, h } = cellRect(m);
      const grey = this.greyness(m, t);
      for (const [layer, alpha] of [[this.grey, grey], [this.orange, 1 - grey]] as const) {
        if (alpha <= 0) continue;
        ctx.globalAlpha = alpha;
        ctx.drawImage(layer.canvas, x, y, w, h, x, y, w, h);
      }
    }
    ctx.globalAlpha = 1;

    for (let i = count; i < runs.length && runs[i].start < t; i++) {
      this.strokeRun(ctx, runs[i], (t - runs[i].start) / drawSec, STYLE.routeColor);
    }
    this.drawLights(t);
  }

  /** Meses com mais corridas usam linhas mais transparentes. */
  private runAlpha(month: number): number {
    return Math.min(0.95, Math.max(0.28, 1.5 / Math.sqrt(this.data.shapesPerMonth[month])));
  }

  /** Linha translúcida e somada à luz de baixo: onde os percursos se repetem, a cor esquenta. */
  private strokeRun(ctx: CanvasRenderingContext2D, run: RetroRun, p: number, color: string): void {
    if (!run.shape) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = this.runAlpha(run.month);
    setLine(ctx, RETRO.lineWidth, color);
    trace(ctx, run.shape, p);
    ctx.stroke();
    ctx.restore();
  }

  private drawLights(t: number): void {
    const { ctx } = this;
    const { radius, haloRadius, trailSec } = RETRO.light;
    const STEPS = 16;
    ctx.save();
    for (const light of this.lights) {
      const alpha = lightAlpha(light, t);
      const head = alpha > 0 && lightAt(light, t);
      if (!head) continue;
      // rastro que afina: o caminho dos últimos instantes, pelo percurso ou pelo ar
      let prev = head;
      for (let k = 1; k <= STEPS; k++) {
        const p = lightAt(light, t - (trailSec * k) / STEPS);
        if (!p) break;
        const fade = 1 - (k - 1) / STEPS;
        ctx.globalAlpha = alpha * fade * 0.9;
        setLine(ctx, 1.5 + (RETRO.lineWidth + 1) * fade, '#ffffff');
        ctx.beginPath();
        ctx.moveTo(...prev);
        ctx.lineTo(...p);
        ctx.stroke();
        prev = p;
      }
      const [x, y] = head;
      const halo = ctx.createRadialGradient(x, y, 0, x, y, haloRadius);
      halo.addColorStop(0, 'rgba(255, 190, 130, 0.75)');
      halo.addColorStop(1, 'rgba(255, 90, 31, 0)');
      ctx.globalAlpha = alpha;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(x, y, haloRadius, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawCounter(t: number): void {
    const { ctx, data, sprites } = this;
    const { baseline, size, subBaseline, subSize } = RETRO.counter;
    const outro = t - data.outroStart;

    let meters = 0;
    let count = 0;
    for (const r of data.runs) {
      if (r.start >= t) break;
      meters += r.distance * clamp01((t - r.start) / data.drawSec);
      count++;
    }

    // Posições calculadas pelo total final: o número cresce para a esquerda sem empurrar nada.
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    const numberFont = `800 ${size}px ${STYLE.font}`;
    const unitFont = `800 ${size * 0.45}px ${STYLE.font}`;
    ctx.font = unitFont;
    const unitW = ctx.measureText('km').width;
    ctx.font = numberFont;
    const numberW = fixedWidth(ctx, km1.format(data.totals.distance / 1000));
    const runnerW = sprites.width * 0.72;
    const left = (W - (runnerW + numberW + 16 + unitW)) / 2;
    const numberRight = left + runnerW + numberW;

    ctx.fillStyle = '#ffffff';
    drawFixed(ctx, km1.format(meters / 1000), numberRight, baseline);
    ctx.fillStyle = STYLE.routeColor;
    ctx.font = unitFont;
    ctx.textAlign = 'left';
    ctx.fillText('km', numberRight + 16, baseline);

    // legenda: contagem durante o ano, totais no fechamento
    ctx.textAlign = 'right';
    ctx.font = `600 ${subSize}px ${STYLE.font}`;
    ctx.fillStyle = '#ffffff';
    // uma legenda sai antes de a outra entrar
    ctx.globalAlpha = 0.75 * (1 - clamp01(outro / 0.25));
    ctx.fillText(plural(count, 'corrida'), numberRight + 16 + unitW, subBaseline);
    ctx.textAlign = 'center';
    ctx.globalAlpha = clamp01((outro - 0.25) / 0.4);
    ctx.fillText(this.summary(), W / 2, subBaseline);
    ctx.restore();

    this.drawRunner(t, left + runnerW * 0.42, baseline + 4);
  }

  /** Legenda da maior corrida, que explica o percurso laranja do globo. */
  private drawHeroCaption(outro: number): void {
    const { longest, runs } = this.data;
    const { x, top, appearAtSec, appearDurSec } = RETRO.heroCaption;
    const alpha = clamp01((outro - appearAtSec) / appearDurSec);
    if (!longest || alpha <= 0) return;
    // se a mais longa do ano foi na esteira, o destaque é só a mais longa com desenho
    const isLongest = runs.every((r) => r.distance <= longest.distance);
    const { ctx } = this;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = STYLE.routeColor;
    ctx.font = `700 28px ${STYLE.font}`;
    ctx.fillText(isLongest ? 'Maior corrida' : 'Maior percurso', x, top + 28);
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 54px ${STYLE.font}`;
    ctx.fillText(`${km1.format(longest.distance / 1000)} km`, x, top + 82);
    ctx.globalAlpha = alpha * 0.75;
    ctx.font = `600 28px ${STYLE.font}`;
    const day = longest.day === 1 ? '1º' : String(longest.day);
    ctx.fillText(`${day} de ${MONTHS[longest.month].toLowerCase()}`, x, top + 120);
    ctx.restore();
  }

  /** Corre ao lado do contador e comemora assim que a última corrida do ano termina. */
  private drawRunner(t: number, x: number, y: number): void {
    const { ctx, data, sprites } = this;
    const party = t - data.outroStart;
    const frames = party >= 0 ? sprites.celebrate : sprites.run;
    const cycle = party >= 0 ? party / 0.85 : t * STYLE.strideHz;
    const sprite = frames[Math.floor((cycle % 1) * frames.length) % frames.length];
    const s = 0.82; // de braços para cima, não encosta nos desenhos de baixo da grade
    ctx.drawImage(sprite, x - sprites.anchorX * s, y - sprites.anchorY * s, sprites.width * s, sprites.height * s);
  }

  private summary(): string {
    const { runs, totals } = this.data;
    const parts = [plural(runs.length, 'corrida')];
    const hours = totals.movingTime / 3600;
    if (totals.movingTime > 0) parts.push(hours >= 1 ? `${int.format(hours)} h` : `${int.format(hours * 60)} min`);
    if (totals.elevationGain >= 1) parts.push(`${int.format(totals.elevationGain)} m de subida`);
    return parts.join('  ·  ');
  }
}

const plural = (n: number, word: string) => `${int.format(n)} ${word}${n === 1 ? '' : 's'}`;

function createLayer(): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  return canvas.getContext('2d')!;
}

function setLine(ctx: CanvasRenderingContext2D, width: number, color: string): void {
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = color;
}

/** Monta o caminho do início até a fração `p` do percurso. */
function trace(ctx: CanvasRenderingContext2D, { xs, ys, cum }: Shape, p: number): void {
  const upTo = cum[cum.length - 1] * p;
  ctx.beginPath();
  ctx.moveTo(xs[0], ys[0]);
  for (let i = 1; i < xs.length; i++) {
    if (cum[i] <= upTo) {
      ctx.lineTo(xs[i], ys[i]);
      continue;
    }
    const f = (upTo - cum[i - 1]) / (cum[i] - cum[i - 1]);
    ctx.lineTo(xs[i - 1] + (xs[i] - xs[i - 1]) * f, ys[i - 1] + (ys[i] - ys[i - 1]) * f);
    break;
  }
}

// Algarismos com largura fixa, para o contador não tremer enquanto gira.
const charWidth = (ctx: CanvasRenderingContext2D, c: string) => ctx.measureText(/\d/.test(c) ? '0' : c).width;

function fixedWidth(ctx: CanvasRenderingContext2D, text: string): number {
  return [...text].reduce((w, c) => w + charWidth(ctx, c), 0);
}

function drawFixed(ctx: CanvasRenderingContext2D, text: string, right: number, y: number): void {
  ctx.textAlign = 'center';
  let x = right - fixedWidth(ctx, text);
  for (const c of text) {
    const w = charWidth(ctx, c);
    ctx.fillText(c, x + w / 2, y);
    x += w;
  }
}
