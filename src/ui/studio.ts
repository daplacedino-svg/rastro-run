// Estúdio: prévia → gerar → resultado. Usado pela página do sobrevoo e pela retrospectiva;
// as duas têm os mesmos ids no HTML (seção #step-studio).

import { VIDEO } from '../config';
import { exportVideo, pickExportMethod, type ExportMethod, type ExportResult } from '../export';
import type { FrameSource } from '../render/frame-source';
import { Preview } from '../render/preview';
import { $, hideError, showError } from './dom';
import { formatDuration, formatSeconds, Stopwatch } from './stopwatch';

type Stat = [label: string, value: string, wide?: boolean];

/** Trabalho feito antes de gerar os quadros (ex.: baixar os mapas). */
export interface PrepareStep {
  label: string;
  /** nome da etapa no resultado */
  lapLabel: string;
  run(onProgress: (fraction: number, detail: string) => void, signal: AbortSignal): Promise<void>;
  /** linhas extras no resultado */
  stats?(): Stat[];
}

export interface StudioOptions {
  /** nome do arquivo sem a extensão */
  fileBase(): string;
  prepare?: PrepareStep;
  /** botões de fora do estúdio que travam durante a geração */
  lockWhileBusy?: (HTMLButtonElement | HTMLSelectElement)[];
}

export class Studio {
  readonly preview: Preview;
  private source: FrameSource | null = null;
  private resultUrl: string | null = null;
  private abort: AbortController | null = null;
  private readonly forcedMethod = new URLSearchParams(location.search).get('metodo') as ExportMethod | null;

  private readonly ui = {
    canvas: $<HTMLCanvasElement>('preview-canvas'),
    video: $<HTMLVideoElement>('result-video'),
    busy: $('busy'),
    busyLabel: $('busy-label'),
    busyBar: $('busy-bar'),
    busyDetail: $('busy-detail'),
    stopwatch: $('stopwatch'),
    controls: $('preview-controls'),
    playBtn: $<HTMLButtonElement>('play-btn'),
    iconPlay: $('icon-play'),
    iconPause: $('icon-pause'),
    scrubber: $<HTMLInputElement>('scrubber'),
    timeLabel: $('time-label'),
    actions: $('actions'),
    exportBtn: $<HTMLButtonElement>('export-btn'),
    result: $('result'),
    downloadBtn: $<HTMLAnchorElement>('download-btn'),
    shareBtn: $<HTMLButtonElement>('share-btn'),
    resultStats: $('result-stats'),
    error: $('studio-error'),
  };

  constructor(private readonly options: StudioOptions) {
    const { ui } = this;
    this.preview = new Preview((frame, total, playing) => {
      ui.scrubber.max = String(total - 1);
      ui.scrubber.value = String(frame);
      ui.timeLabel.textContent = formatSeconds((frame / VIDEO.fps) * 1000);
      ui.iconPlay.toggleAttribute('hidden', playing);
      ui.iconPause.toggleAttribute('hidden', !playing);
    });
    ui.playBtn.addEventListener('click', () => (this.preview.isPlaying ? this.preview.pause() : this.preview.play()));
    ui.scrubber.addEventListener('input', () => {
      this.preview.pause();
      this.preview.show(Number(ui.scrubber.value));
    });
    ui.exportBtn.addEventListener('click', () => void this.startExport());
    $('cancel-btn').addEventListener('click', () => this.abort?.abort(new DOMException('Cancelado', 'AbortError')));
    $('back-btn').addEventListener('click', () => {
      this.showPreviewUi();
      this.preview.resume();
    });
  }

  setSource(source: FrameSource): void {
    this.source = source;
    this.preview.setSource(source);
  }

  /** Volta a tela para o modo prévia (sem o resultado de um vídeo anterior). */
  showPreviewUi(): void {
    const { ui } = this;
    ui.video.pause();
    ui.video.hidden = true;
    ui.canvas.hidden = false;
    ui.result.hidden = true;
    ui.controls.hidden = false;
    ui.actions.hidden = false;
    hideError(ui.error);
  }

  showError(msg: string): void {
    showError(this.ui.error, msg);
  }

  private async startExport(): Promise<void> {
    const { ui, source } = this;
    const { prepare } = this.options;
    if (!source || this.abort) return;
    const abort = (this.abort = new AbortController());
    const { signal } = abort;
    hideError(ui.error);
    this.preview.suspend();
    this.setBusy(true);
    const watch = new Stopwatch(ui.stopwatch);
    watch.start();
    const wakeLock = await requestWakeLock();

    try {
      const method = await pickExportMethod(this.forcedMethod);
      if (!method) throw new Error('Este navegador não consegue gerar vídeo. Tente o Chrome ou o Safari atualizados.');

      if (prepare) {
        ui.busyLabel.textContent = prepare.label;
        await prepare.run((fraction, detail) => {
          ui.busyBar.style.width = `${(fraction * 100).toFixed(1)}%`;
          ui.busyDetail.textContent = detail;
        }, signal);
        watch.lap(prepare.lapLabel);
      }

      ui.busyLabel.textContent = method === 'webcodecs' ? 'Gerando vídeo…' : 'Gravando vídeo (tempo real)…';
      ui.busyBar.style.width = '0%';
      const renderStart = performance.now();
      const result = await exportVideo(
        source,
        method,
        ({ frame, total }) => {
          ui.busyBar.style.width = `${((frame / total) * 100).toFixed(1)}%`;
          const fps = frame / ((performance.now() - renderStart) / 1000);
          ui.busyDetail.textContent = `quadro ${frame} de ${total} · ${fps.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} q/s`;
        },
        signal,
      );
      watch.lap('Gerando vídeo');
      this.showResult(result, watch.stop(), watch.laps);
    } catch (err) {
      watch.stop();
      if (!signal.aborted) {
        console.error(err);
        this.showError(err instanceof Error ? err.message : 'Algo deu errado ao gerar o vídeo.');
      }
      this.preview.resume();
    } finally {
      this.abort = null;
      this.setBusy(false);
      void wakeLock?.release().catch(() => {});
    }
  }

  private showResult(result: ExportResult, totalMs: number, laps: { name: string; ms: number }[]): void {
    const { ui } = this;
    if (this.resultUrl) URL.revokeObjectURL(this.resultUrl);
    this.resultUrl = URL.createObjectURL(result.blob);
    const fileName = `${this.options.fileBase()}.${result.extension}`;

    ui.video.src = this.resultUrl;
    ui.video.muted = true;
    ui.video.hidden = false;
    ui.canvas.hidden = true;
    void ui.video.play().catch(() => {});

    ui.downloadBtn.href = this.resultUrl;
    ui.downloadBtn.download = fileName;
    ui.downloadBtn.textContent = `Baixar ${result.extension.toUpperCase()}`;

    const file = new File([result.blob], fileName, { type: result.blob.type });
    ui.shareBtn.hidden = !(navigator.canShare?.({ files: [file] }) ?? false);
    ui.shareBtn.onclick = () => void navigator.share({ files: [file] }).catch(() => {});

    const stats: Stat[] = [
      ['Tempo total de geração', formatDuration(totalMs), true],
      ...laps.map((l): Stat => [l.name, formatSeconds(l.ms)]),
      ['Método', result.method === 'webcodecs' ? 'WebCodecs (MP4)' : `MediaRecorder (${result.extension.toUpperCase()})`],
      ['Tamanho', `${(result.blob.size / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`],
      ...(this.options.prepare?.stats?.() ?? []),
    ];
    ui.resultStats.innerHTML = stats
      .map(([k, v, wide]) => `<div${wide ? ' class="wide"' : ''}><dt>${k}</dt><dd>${v}</dd></div>`)
      .join('');

    ui.controls.hidden = true;
    ui.actions.hidden = true;
    ui.result.hidden = false;
  }

  private setBusy(on: boolean): void {
    const { ui } = this;
    ui.busy.hidden = !on;
    for (const el of [ui.exportBtn, ui.playBtn, ui.scrubber, ...(this.options.lockWhileBusy ?? [])]) el.disabled = on;
    if (on) {
      ui.busyBar.style.width = '0%';
      ui.busyLabel.textContent = 'Preparando…';
      ui.busyDetail.textContent = 'Mantenha esta tela aberta';
    }
  }
}

async function requestWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    return (await navigator.wakeLock?.request('screen')) ?? null;
  } catch {
    return null;
  }
}
