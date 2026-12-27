// Conversa com o Realtime Database: cada sala fica em salas/CODIGO.
import { initializeApp, getDatabase, ref, onValue, runTransaction, onDisconnect, set, goOffline, goOnline } from '../vendor/libs.js?v=3';
import { urlDoBanco } from './config.js';

export const configurado = Boolean(urlDoBanco);
const db = configurado ? getDatabase(initializeApp({ databaseURL: urlDoBanco })) : null;

const caminho = (codigo) => ref(db, `salas/${codigo}`);

export const acompanhar = (codigo, aoMudar, aoFalhar) =>
  onValue(caminho(codigo), (s) => aoMudar(s.val()), aoFalhar);

export const acompanharConexao = (aoMudar) =>
  onValue(ref(db, '.info/connected'), (s) => aoMudar(s.val() === true));

export function reconectar() {
  goOffline(db);
  goOnline(db);
}

/** Aplica uma ação das regras. Devolve true se ela valeu e foi gravada. */
export async function agir(codigo, acao) {
  const r = await runTransaction(caminho(codigo), (sala) => (sala ? acao(sala) : undefined));
  return r.committed;
}

/** Cria a sala se o código estiver livre ou for de uma sala com mais de um dia. */
export async function criar(codigo, sala) {
  const r = await runTransaction(caminho(codigo), (atual) =>
    atual && sala.criadaEm - atual.criadaEm < 24 * 3600 * 1000 ? undefined : sala);
  return r.committed;
}

export async function marcarPresenca(codigo, pid) {
  const p = ref(db, `salas/${codigo}/presenca/${pid}`);
  await onDisconnect(p).remove();
  await set(p, true);
}

export async function sairDaPresenca(codigo, pid) {
  await onDisconnect(ref(db, `salas/${codigo}/presenca/${pid}`)).cancel();
}
