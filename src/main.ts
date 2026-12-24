import './ui/styles.css';
import { videoDurationSec } from './config';
import { buildCameraPath } from './map/camera';
import { createMap, type RastroMap } from './map/create-map';
import { preloadTiles } from './map/preload';
import { tileCacheStats } from './map/tile-cache';
import { getTileSource } from './map/tile-sources';
import { loadRunnerSprites, type RunnerSprites } from './overlay/runner';
import { formatKm } from './overlay/hud';
import { parseTrackFile, TrackParseError, type RawTrack } from './parsers';
import { Compositor } from './render/compositor';
import { renderFrameExact, sceneFrames, type Scene } from './render/scene';
import { activityUrl } from './strava/client';
import { initStravaPanel } from './ui/strava-panel';
import { Route } from './track/route';
import { computeStats, type RunStats } from './track/stats';
import { $, hideError, showError } from './ui/dom';
import { Studio } from './ui/studio';

const ui = {
  stepUpload: $('step-upload'),
  stepStudio: $('step-studio'),
  dropzone: $('dropzone'),
  fileInput: $<HTMLInputElement>('file-input'),
  sampleBtn: $<HTMLButtonElement>('sample-btn'),
  uploadError: $('upload-error'),
  canvas: $<HTMLCanvasElement>('preview-canvas'),
  loading: $('loading'),
  trackInfo: $('track-info'),
  newFileBtn: $<HTMLButtonElement>('new-file-btn'),
  attribution: $('attribution'),
  mapHost: $('map-host'),
};

const tileSource = getTileSource();
ui.attribution.innerHTML = `Mapa: ${tileSource.attribution} · <a href="https://maplibre.org" target="_blank" rel="noopener">MapLibre</a>`;

// ---------- estado ----------
let rmap: RastroMap | null = null;
let sprites: RunnerSprites | null = null;
let compositor: Compositor | null = null;
let route: Route | null = null;
let runStats: RunStats | null = null;
let scene: Scene | null = null;
let tileCount = { total: 0, failed: 0 };

const studio = new Studio({
  fileBase: () => `rodagem-run-${new Date().toISOString().slice(0, 10)}`,
  lockWhileBusy: [ui.newFileBtn],
  prepare: {
    label: 'Baixando mapas…',
    lapLabel: 'Baixando mapas',
    async run(onProgress, signal) {
      if (!scene) return;
      tileCount = await preloadTiles(
        scene.rmap.map,
        scene.path,
        tileSource,
        (f, done, total) => onProgress(f, `${done} de ${total} pedaços do mapa`),
        signal,
      );
    },
    stats: () => [
      ['Tiles', `${tileCount.total}${tileCount.failed ? ` (${tileCount.failed} falharam)` : ''}`],
      ['Cache de mapa', `${tileCacheStats().megabytes.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`],
    ],
  },
});

// ---------- carregar arquivo ----------
ui.fileInput.addEventListener('change', () => {
  const file = ui.fileInput.files?.[0];
  if (file) void loadFile(file);
  ui.fileInput.value = '';
});

ui.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  ui.dropzone.classList.add('dragging');
});
ui.dropzone.addEventListener('dragleave', () => ui.dropzone.classList.remove('dragging'));
ui.dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  ui.dropzone.classList.remove('dragging');
  const file = e.dataTransfer?.files[0];
  if (file) void loadFile(file);
});

ui.sampleBtn.addEventListener('click', async () => {
  try {
    const res = await fetch('/samples/exemplo.gpx');
    const text = res.ok ? await res.text() : '';
    // alguns hosts devolvem o index.html no lugar de um arquivo ausente (fallback de SPA)
    if (!/<gpx[\s>]/i.test(text.slice(0, 2000))) throw new Error('exemplo ausente');
    await loadFile(new File([text], 'exemplo.gpx', { type: 'application/gpx+xml' }));
  } catch {
    showError(ui.uploadError, 'O arquivo de exemplo ainda não foi incluído no projeto.');
  }
});

/** De onde veio o trajeto: arquivo enviado ou atividade do Strava. */
type TrackSource = { kind: 'file'; fileName: string } | { kind: 'strava'; activityId: number };

async function loadFile(file: File) {
  hideError(ui.uploadError);
  let raw: RawTrack;
  try {
    raw = await parseTrackFile(file);
  } catch (err) {
    showError(ui.uploadError, err instanceof TrackParseError ? err.message : 'Não foi possível ler este arquivo.');
    console.error(err);
    return;
  }
  await loadTrack(raw, { kind: 'file', fileName: file.name });
}

async function loadTrack(raw: RawTrack, source: TrackSource) {
  hideError(ui.uploadError);
  route = new Route(raw);
  runStats = computeStats(raw, route.displayDistance);
  showStudio();
  renderTrackInfo(raw, route, source);

  if (!rmap) {
    ui.loading.hidden = false;
    try {
      [rmap, sprites] = await Promise.all([createMap(ui.mapHost, tileSource), loadRunnerSprites()]);
      compositor = new Compositor(rmap.map, sprites, tileSource.videoCredit, ui.canvas);
    } catch (err) {
      console.error(err);
      studio.showError('Não foi possível carregar o mapa. Verifique sua conexão.');
      return;
    } finally {
      ui.loading.hidden = true;
    }
  }
  rebuildScene();
  studio.preview.play();
}

function rebuildScene() {
  if (!rmap || !route || !compositor || !runStats) return;
  const path = buildCameraPath(route, rmap.map);
  scene = { rmap, route, path, compositor, stats: runStats };
  studio.setSource(sceneFrames(scene));
  if (import.meta.env.DEV) {
    const s = scene;
    (window as unknown as { __rastro: unknown }).__rastro = {
      scene: s,
      preview: studio.preview,
      tileCacheStats,
      renderExact: (i: number) => renderFrameExact(s, i),
    };
  }
}

function renderTrackInfo(raw: RawTrack, r: Route, source: TrackSource) {
  // mesmo tempo do cartão do vídeo: em movimento (do relógio/Strava ou calculado sem as paradas)
  const moving = runStats?.movingTime;
  const items: [string, string, boolean?][] = [
    ['Distância', formatKm(r.displayDistance)],
    ['Tempo em movimento', moving ? formatClock(moving * 1000) : '—'],
    ['Duração do vídeo', `${Math.round(videoDurationSec(r.displayDistance))} s`],
    ['Pontos de GPS', raw.points.length.toLocaleString('pt-BR')],
  ];
  if (source.kind === 'file') items.push(['Arquivo', source.fileName, true]);
  else items.push(['Atividade do Strava', raw.name ?? 'Sem nome', true]);
  ui.trackInfo.innerHTML = items
    .map(
      ([k, v, wide]) =>
        `<div${wide ? ' class="wide"' : ''}><dt>${k}</dt><dd title="${escapeHtml(v)}">${escapeHtml(v)}</dd></div>`,
    )
    .join('');
  if (source.kind === 'strava') {
    // o Strava exige o link "Ver no Strava" onde os dados dele aparecem
    const link = document.createElement('a');
    link.className = 'strava-view';
    link.href = activityUrl(source.activityId);
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'View on Strava'; // texto exigido pelas regras de marca do Strava
    ui.trackInfo.lastElementChild?.append(link);
  }
}

// ---------- Strava ----------
void initStravaPanel({
  onPick: (raw, activity) => loadTrack(raw, { kind: 'strava', activityId: activity.id }),
});

ui.newFileBtn.addEventListener('click', () => {
  studio.preview.pause();
  ui.stepStudio.hidden = true;
  ui.stepUpload.hidden = false;
});

// ---------- utilidades ----------
function showStudio() {
  ui.stepUpload.hidden = true;
  ui.stepStudio.hidden = false;
  studio.showPreviewUi();
}

function formatClock(ms: number): string {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}h${String(m).padStart(2, '0')}min` : `${m}min${String(sec).padStart(2, '0')}s`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
