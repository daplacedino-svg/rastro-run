import { VIDEO } from '../config';
import type { FrameSource } from './frame-source';

/** Prévia em tempo real, desenhada no mesmo canvas que vai para o vídeo. */
export class Preview {
  private source: FrameSource | null = null;
  private frame = 0;
  private playing = false;
  private raf = 0;
  private startedAt = 0;
  private suspended = false;

  constructor(private readonly onFrame: (frame: number, total: number, playing: boolean) => void) {}

  private bound = new WeakSet<object>();
  private drawing = false;

  setSource(source: FrameSource): void {
    this.pause();
    this.source = source;
    const live = source.live;
    if (live && !this.bound.has(live.key)) {
      this.bound.add(live.key);
      // Com a prévia parada, tiles que chegam depois fazem o MapLibre redesenhar sozinho;
      // aproveita esse render para atualizar o canvas da prévia.
      live.subscribe(() => {
        const current = this.source?.live;
        if (current?.key !== live.key || this.playing || this.suspended || this.drawing) return;
        current.redraw(this.frame);
      });
    }
    this.show(0);
  }

  get total(): number {
    return this.source?.total ?? 0;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  show(frame: number): void {
    if (!this.source || this.suspended) return;
    this.frame = Math.max(0, Math.min(this.total - 1, frame));
    this.drawing = true;
    try {
      this.source.renderFast(this.frame);
    } finally {
      this.drawing = false;
    }
    this.onFrame(this.frame, this.total, this.playing);
  }

  play(): void {
    if (!this.source || this.playing || this.suspended) return;
    if (this.frame >= this.total - 1) this.frame = 0;
    this.playing = true;
    this.startedAt = performance.now() - (this.frame / VIDEO.fps) * 1000;
    const tick = () => {
      if (!this.playing) return;
      const f = Math.floor(((performance.now() - this.startedAt) / 1000) * VIDEO.fps);
      if (f >= this.total) {
        this.playing = false;
        this.show(this.total - 1);
        return;
      }
      this.show(f);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
    this.onFrame(this.frame, this.total, true);
  }

  pause(): void {
    this.playing = false;
    cancelAnimationFrame(this.raf);
    if (this.source) this.onFrame(this.frame, this.total, false);
  }

  /** A exportação assume o canvas; a prévia fica congelada até `resume`. */
  suspend(): void {
    this.pause();
    this.suspended = true;
  }

  resume(): void {
    this.suspended = false;
    this.show(this.frame);
  }
}
