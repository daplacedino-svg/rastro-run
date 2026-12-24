// Página /retrospectiva: conecta no Strava, busca as corridas do ano e gera o vídeo.

import '../ui/styles.css';
import { loadRunnerSprites } from '../overlay/runner';
import {
  OAUTH_MESSAGES,
  STRAVA_LOGIN_URL,
  StravaClientError,
  errorMessage,
  fetchYearRuns,
  getStatus,
  logout,
  type YearRun,
} from '../strava/client';
import { $, hideError, showError } from '../ui/dom';
import { Studio } from '../ui/studio';
import { RetroRenderer } from './renderer';
import { buildLights } from './lights';
import { sampleYear } from './sample';
import { buildYear } from './year';

const OLDEST_YEAR = 2009; // ano em que o Strava começou

const ui = {
  stepSetup: $('step-setup'),
  stepStudio: $('step-studio'),
  stravaBox: $('strava-box'),
  connectBtn: $<HTMLAnchorElement>('strava-connect'),
  connected: $('strava-connected'),
  hello: $('strava-hello'),
  logoutBtn: $<HTMLButtonElement>('strava-logout'),
  year: $<HTMLSelectElement>('year-select'),
  loadBtn: $<HTMLButtonElement>('load-year-btn'),
  error: $('setup-error'),
  sampleBtn: $<HTMLButtonElement>('sample-btn'),
  sampleNote: $('sample-note'),
  stravaView: $('strava-view'),
  canvas: $<HTMLCanvasElement>('preview-canvas'),
  newBtn: $<HTMLButtonElement>('new-file-btn'),
};

const today = new Date();
for (let y = today.getFullYear(); y >= OLDEST_YEAR; y--) ui.year.add(new Option(String(y)));
// em janeiro a retrospectiva que interessa ainda é a do ano que acabou
if (today.getMonth() === 0) ui.year.selectedIndex = 1;

let shownYear = today.getFullYear();
const studio = new Studio({
  fileBase: () => `rodagem-run-retrospectiva-${shownYear}`,
  lockWhileBusy: [ui.newBtn],
});

ui.connectBtn.href = `${STRAVA_LOGIN_URL}?volta=retrospectiva`;
ui.loadBtn.addEventListener('click', () => void loadYear(Number(ui.year.value)));
ui.sampleBtn.addEventListener('click', () => void guard(() => show(today.getFullYear(), sampleYear(today.getFullYear()), true)));
ui.newBtn.addEventListener('click', () => {
  studio.preview.pause();
  ui.stepStudio.hidden = true;
  ui.stepSetup.hidden = false;
});
ui.logoutBtn.addEventListener('click', async () => {
  ui.logoutBtn.disabled = true;
  await logout().catch(() => {});
  ui.logoutBtn.disabled = false;
  setConnected(false);
});

void init();

async function init() {
  const params = new URLSearchParams(location.search);
  const oauthResult = params.get('strava');
  if (oauthResult) {
    params.delete('strava');
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
    if (OAUTH_MESSAGES[oauthResult]) showError(ui.error, OAUTH_MESSAGES[oauthResult]);
  }
  const status = await getStatus();
  if (!status.configured || !status.public) {
    showError(ui.error, 'A conexão com o Strava está indisponível agora. Tente de novo mais tarde.');
    return;
  }
  ui.stravaBox.hidden = false;
  setConnected(!!status.connected, status.athlete?.firstname);
}

function setConnected(on: boolean, firstname?: string) {
  ui.connectBtn.hidden = on;
  ui.connected.hidden = !on;
  if (on) ui.hello.textContent = firstname ? `Olá, ${firstname}! Escolha o ano:` : 'Escolha o ano:';
}

async function loadYear(year: number) {
  ui.loadBtn.disabled = ui.year.disabled = true;
  ui.loadBtn.textContent = 'Buscando corridas…';
  await guard(async () => {
    const runs = await fetchYearRuns(year, (n) => (ui.loadBtn.textContent = `Buscando corridas… ${n}`));
    if (!runs.length) showError(ui.error, `Nenhuma corrida encontrada em ${year}.`);
    else await show(year, runs, false);
  });
  ui.loadBtn.disabled = ui.year.disabled = false;
  ui.loadBtn.textContent = 'Criar retrospectiva';
}

async function show(year: number, runs: YearRun[], isSample: boolean) {
  const sprites = await loadRunnerSprites();
  shownYear = year;
  ui.stepSetup.hidden = true;
  ui.stepStudio.hidden = false;
  ui.sampleNote.hidden = !isSample;
  ui.stravaView.hidden = isSample;
  studio.showPreviewUi();
  studio.setSource(new RetroRenderer(ui.canvas, buildYear(year, runs), sprites));
  studio.preview.play();
  if (import.meta.env.DEV) (window as unknown as { __retro: unknown }).__retro = { show, studio, buildYear, sampleYear, buildLights };
}

async function guard(task: () => Promise<void>) {
  hideError(ui.error);
  try {
    await task();
  } catch (err) {
    if (!(err instanceof StravaClientError)) {
      console.error(err);
      showError(ui.error, 'Não foi possível montar a retrospectiva. Tente de novo.');
      return;
    }
    showError(ui.error, errorMessage(err.code));
    if (err.code === 'desconectado') setConnected(false);
  }
}
