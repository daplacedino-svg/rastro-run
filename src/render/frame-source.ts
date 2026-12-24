/**
 * Um vídeo como sequência de quadros desenhados num canvas. A prévia e a exportação só conhecem
 * esta interface, então servem tanto para a corrida no mapa quanto para a retrospectiva.
 */
export interface FrameSource {
  readonly canvas: HTMLCanvasElement;
  readonly total: number;
  /** Desenha o quadro esperando tudo o que ele precisa (exportação quadro a quadro). */
  renderExact(i: number): Promise<void> | void;
  /** Desenha o quadro com o que já estiver carregado (tempo real). */
  renderFast(i: number): void;
  /** Só para cenas cujo conteúdo muda sozinho (tiles do mapa chegando com a prévia parada). */
  live?: {
    /** identifica a origem, para assinar uma vez só */
    key: object;
    subscribe(onChange: () => void): void;
    /** redesenha o quadro atual sem provocar outro render */
    redraw(i: number): void;
  };
}
