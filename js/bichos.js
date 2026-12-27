// Os personagens: cada jogador ganha um corpo, uma cor e um acessório pela
// ordem de entrada, e a cara muda conforme o que aconteceu com ele.
import { html, svg, nothing } from '../vendor/libs.js?v=4';

const CORES = ['#ff5a47', '#2fa8e0', '#ffb01f', '#36b86b', '#b06bf0', '#ff7ab8', '#22b8a6', '#ff8a3d'];

const CORPOS = [
  (c) => svg`<rect x="16" y="16" width="68" height="74" rx="11" fill=${c}/><path d="M26 16v74" stroke="#000" stroke-opacity=".16" stroke-width="5"/>`,
  (c) => svg`<ellipse cx="50" cy="54" rx="38" ry="36" fill=${c}/>`,
  (c) => svg`<path d="M15 91V50a35 35 0 0 1 70 0v41l-12-8-11 8-12-8-12 8-11-8z" fill=${c}/>`,
  (c) => svg`<path d="M50 24 78 40v30L50 86 22 70V40z" fill=${c} stroke=${c} stroke-width="14" stroke-linejoin="round"/>`,
];

const TINTA = '#1b1033';
const ACESSORIOS = [
  nothing,
  svg`<g fill="none" stroke=${TINTA} stroke-width="3.500"><circle cx="38" cy="47" r="13"/><circle cx="62" cy="47" r="13"/></g>`,
  svg`<path d="M28 21h44M36 20V4h28v16" fill=${TINTA} stroke=${TINTA} stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/><path d="M36 15h28" stroke="#ff5a47" stroke-width="5"/>`,
  svg`<path d="M50 14 32 5v18zM50 14l18-9v18z" fill="#ff3d7f" stroke="#ff3d7f" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="14" r="5" fill="#fff"/>`,
  svg`<path d="M50 62c-5-6-14-5-20 2 7 4 15 4 20 0 5 4 13 4 20 0-6-7-15-8-20-2z" fill=${TINTA}/>`,
];

const COROA = svg`<path d="M27 22 24 1l14 9L50-3l12 13 14-9-3 21z" fill="#ffd43b" stroke="#b87900" stroke-width="3" stroke-linejoin="round"/>`;

const olhos = (dx, dy) => svg`<g class="olhos"><circle cx="38" cy="47" r="10" fill="#fff"/><circle cx="62" cy="47" r="10" fill="#fff"/>
  <circle cx=${38 + dx} cy=${47 + dy} r="5" fill=${TINTA}/><circle cx=${62 + dx} cy=${47 + dy} r="5" fill=${TINTA}/></g>`;
const traco = (d) => svg`<path d=${d} fill="none" stroke=${TINTA} stroke-width="4.500" stroke-linecap="round" stroke-linejoin="round"/>`;

const CARAS = {
  normal: svg`${olhos(1, 1)}${traco('M41 70q9 7 18 0')}`,
  feliz: svg`${traco('M29 49q9-11 18 0M53 49q9-11 18 0')}<path d="M37 65h26q-2 15-13 15T37 65z" fill=${TINTA}/>`,
  pensando: svg`${olhos(4, -4)}${traco('M44 72h12')}`,
  mentiu: svg`${olhos(4, 0)}${traco('M38 74q12 5 22-3')}<path class="nariz" d="M50 57h42a5 5 0 0 1 0 10H50z" fill="#ffd9b8" stroke=${TINTA} stroke-width="3"/>`,
  caiu: svg`${traco('M31 40l14 14M45 40 31 54M55 40l14 14M69 40 55 54')}<ellipse cx="50" cy="73" rx="7" ry="8" fill=${TINTA}/>`,
  dormindo: svg`${traco('M30 49h16M54 49h16M45 72h10')}`,
};

/** Desenha o personagem de um jogador. `cara` é uma das chaves de CARAS. */
export function bicho(jogador, cara = 'normal', { coroa = false } = {}) {
  const i = jogador.ordem - 1;
  // Os ciclos têm tamanhos diferentes para as combinações demorarem a repetir.
  const acessorio = coroa ? COROA : ACESSORIOS[i % ACESSORIOS.length];
  return html`<svg class="bicho ${cara}" style="--atraso:${-(i % 5) * 0.7}s" viewBox="0 -8 100 102" aria-hidden="true">
    ${CORPOS[i % CORPOS.length](CORES[i % CORES.length])}${CARAS[cara]}${acessorio}</svg>`;
}
