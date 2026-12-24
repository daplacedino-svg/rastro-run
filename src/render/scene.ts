import type { CameraPath } from '../map/camera';
import { applyPose } from '../map/camera';
import { renderNow, type RastroMap } from '../map/create-map';
import type { Route } from '../track/route';
import type { RunStats } from '../track/stats';
import type { Compositor } from './compositor';
import type { FrameSource } from './frame-source';

/** Tudo o que é preciso para desenhar qualquer quadro do vídeo. */
export interface Scene {
  rmap: RastroMap;
  route: Route;
  path: CameraPath;
  compositor: Compositor;
  stats: RunStats;
}

/** Posiciona mapa e trajeto no quadro `i` (sem desenhar). */
export function setFrame(scene: Scene, i: number): void {
  applyPose(scene.rmap.map, scene.path.frames[i]);
}

/** Desenha o quadro `i` completo, esperando todos os tiles. Usado na exportação. */
export async function renderFrameExact(scene: Scene, i: number): Promise<void> {
  setFrame(scene, i);
  await renderNow(scene.rmap.map);
  scene.compositor.draw(scene.path, scene.route, i, scene.stats);
}

/** Desenha o quadro `i` com o que já estiver carregado (tempo real). */
export function renderFrameFast(scene: Scene, i: number): void {
  setFrame(scene, i);
  scene.rmap.map.redraw();
  scene.compositor.draw(scene.path, scene.route, i, scene.stats);
}

export function sceneFrames(scene: Scene): FrameSource {
  const { map } = scene.rmap;
  return {
    canvas: scene.compositor.canvas,
    total: scene.path.frames.length,
    renderExact: (i) => renderFrameExact(scene, i),
    renderFast: (i) => renderFrameFast(scene, i),
    live: {
      key: map,
      subscribe: (onChange) => void map.on('render', onChange),
      redraw: (i) => scene.compositor.draw(scene.path, scene.route, i, scene.stats),
    },
  };
}
