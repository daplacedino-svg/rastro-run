import { VIDEO } from '../config';

// Parâmetros da retrospectiva do ano (medidas em px do vídeo 1080×1920).
export const RETRO = {
  bg: '#0e121c',
  /** o vídeo abre no meio da ação: no primeiro quadro, janeiro já está sendo desenhado há este tempo */
  prerollSec: 0.45,
  /**
   * Fechamento: começa no quadro em que a última corrida termina. No mesmo instante o boneco
   * comemora e os percursos se soltam para formar o globo, sem pausa.
   */
  outroSec: 6,
  /** tempo para passar o ano inteiro: base + k·√corridas, com piso e teto (50 corridas ≈ 12 s) */
  fill: { baseSec: 5, perSqrtRunSec: 1, minSec: 7, maxSec: 17 },
  /** tempo para desenhar um percurso (menos corridas no ano = mais tempo para cada uma) */
  drawSec: { min: 0.6, max: 1.4 },
  /** quanto as últimas luzinhas demoram para apagar, em segundos */
  settleSec: 0.35,
  /** luzinhas que desenham os percursos e voam de um para o outro (src/retro/lights.ts) */
  light: {
    radius: 8,
    haloRadius: 26,
    /** comprimento do rastro, em segundos */
    trailSec: 0.16,
    /** voo entre dois percursos */
    minFlightSec: 0.22,
    maxFlightSec: 0.7,
    /** com outras luzes correndo, uma parada há mais tempo que isso se apaga em vez de voltar */
    maxWaitSec: 0.8,
  },

  /** o mês em andamento fica laranja; quando termina, vai para o cinza neste tempo */
  doneColor: '#8a909c',
  /** mais escuro que o do nome: as linhas se somam e clareiam onde se cruzam */
  doneLineColor: '#5a606c',
  greySec: 0.7,

  /** grade 3×4, entre as faixas que o Stories/Reels cobrem (14% em cima, 20% embaixo) */
  grid: { left: 40, right: VIDEO.width - 40, top: 350, bottom: 1334, cols: 3, rows: 4 },
  labelSize: 32,
  /** espaço livre em volta do desenho, dentro do quadrante */
  cellPad: { x: 26, top: 50, bottom: 14 },
  lineWidth: 4,

  /** globo do fechamento; tempos em segundos desde o início do fechamento */
  globe: {
    x: VIDEO.width / 2,
    y: 840,
    radius: 405,
    lineWidth: 3,
    /** tudo fica cinza e só a maior corrida do ano acende em laranja, enquanto os percursos se soltam */
    recolorSec: 0.4,
    lineColor: '#626875',
    hero: { lineWidth: 8, glowWidth: 26, reach: 0.62 },
    staggerSec: 0.7,
    flySec: 0.95,
    /** tamanho de cada percurso na esfera (radianos do centro à borda) */
    overlap: 1.35,
    minPatches: 36,
    minReach: 0.16,
    maxReach: 0.7,
    axisTilt: 0.4,
    /** giro em radianos por segundo: desacelera até passar devagar com a maior corrida de frente */
    spinSpeed: 1.5,
    slowSpeed: 0.3,
    slowFromSec: 2.3,
    slowDownSec: 1.2,
    /** quando a maior corrida fica bem de frente */
    heroFrontSec: 4.8,
  },

  /** distância e data da maior corrida, no canto ao lado do globo; tempos desde o início do fechamento */
  heroCaption: { x: 56, top: 366, appearAtSec: 1.9, appearDurSec: 0.4 },

  /** contador do ano */
  counter: { baseline: 1494, size: 124, subBaseline: 1546, subSize: 34 },
} as const;
