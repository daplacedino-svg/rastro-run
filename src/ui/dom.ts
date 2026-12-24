export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function showError(el: HTMLElement, msg: string): void {
  el.textContent = msg;
  el.hidden = false;
}

export function hideError(el: HTMLElement): void {
  el.hidden = true;
}
