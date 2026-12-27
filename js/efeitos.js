// Sons feitos na hora com Web Audio (sem arquivos), vibração e confete.

let audio = null;
let ligado = true;
try { ligado = localStorage.getItem('som') !== 'nao'; } catch { /* aba privada */ }

export const somLigado = () => ligado;
export function alternarSom() {
  ligado = !ligado;
  try { localStorage.setItem('som', ligado ? 'sim' : 'nao'); } catch { /* aba privada */ }
  if (ligado) tocar('pop');
}

/** O navegador só libera áudio depois de um toque na tela. */
export function destravarAudio() {
  audio ??= window.AudioContext ? new AudioContext() : null;
  if (audio && audio.state !== 'running') audio.resume().catch(() => {});
}

function nota(freq, quando, duracao, { tipo = 'triangle', volume = 0.18, ate = freq } = {}) {
  const t = audio.currentTime + quando;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(ate, t + duracao);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duracao);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + duracao + 0.05);
}

const SONS = {
  toque: () => nota(420, 0, 0.07, { ate: 620, volume: 0.09 }),
  pop: () => nota(300, 0, 0.13, { ate: 900, tipo: 'sine', volume: 0.2 }),
  vez: () => [523, 784].forEach((f, i) => nota(f, i * 0.12, 0.25)),
  tambor: () => { for (let i = 0; i < 18; i++) nota(150, i * 0.05, 0.06, { ate: 60, volume: 0.08 + i * 0.012 }); },
  mentira: () => [311, 293, 277].forEach((f, i) => nota(f, i * 0.2, 0.2, { tipo: 'sawtooth', volume: 0.09 }))
    || nota(261, 0.6, 0.75, { tipo: 'sawtooth', volume: 0.1, ate: 196 }),
  verdade: () => [523, 659, 784, 1047].forEach((f, i) => nota(f, i * 0.09, i === 3 ? 0.6 : 0.16)),
  pontos: () => [660, 880, 1175].forEach((f, i) => nota(f, i * 0.08, 0.14, { tipo: 'sine' })),
  vitoria: () => [523, 523, 523, 698, 880, 784, 1047].forEach((f, i) =>
    nota(f, [0, 0.13, 0.26, 0.39, 0.6, 0.8, 0.98][i], i === 6 ? 0.9 : 0.2)),
};

export function tocar(som) {
  if (ligado && audio?.state === 'running') SONS[som]();
}

export const vibrar = (padrao) => navigator.vibrate?.(padrao);

const parado = matchMedia('(prefers-reduced-motion: reduce)');
export const semMovimento = () => parado.matches;

export function confete(quantos = 90) {
  if (semMovimento()) return;
  const tela = document.createElement('canvas');
  const [l, a] = [tela.width, tela.height] = [innerWidth, innerHeight];
  tela.className = 'confete';
  document.body.append(tela);
  const c = tela.getContext('2d');
  const cores = ['#ffc933', '#ff5a47', '#2fa8e0', '#36b86b', '#ff7ab8', '#fff'];
  const papeis = Array.from({ length: quantos }, (_, i) => ({
    x: l * (i % 2 ? 0.95 : 0.05), y: a * 0.6, giro: Math.random() * 6, cor: cores[i % cores.length], t: 6 + Math.random() * 7,
    vx: (i % 2 ? -1 : 1) * (60 + Math.random() * l * 0.9), vy: -a * (0.55 + Math.random() * 0.75),
  }));
  const inicio = performance.now();
  let antes = inicio;
  const quadro = (agora) => {
    const dt = Math.min(0.04, (agora - antes) / 1000);
    antes = agora;
    c.clearRect(0, 0, l, a);
    for (const p of papeis) {
      p.vy += a * 1.1 * dt;
      p.vx *= 1 - 0.9 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.giro += 7 * dt;
      c.save();
      c.translate(p.x, p.y);
      c.rotate(p.giro);
      c.scale(1, Math.cos(p.giro * 1.7));
      c.fillStyle = p.cor;
      c.fillRect(-p.t / 2, -p.t / 3, p.t, p.t * 0.66);
      c.restore();
    }
    if (agora - inicio < 3500) requestAnimationFrame(quadro);
    else tela.remove();
  };
  requestAnimationFrame(quadro);
}
