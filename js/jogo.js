// Regras do jogo, sem tela nem rede. Cada ação recebe a sala, altera e devolve
// a sala. Devolver undefined significa "não vale agora" e nada é gravado.

export const MAX_RESPOSTA = 200;
export const MAX_NOME = 16;
export const METAS = [15, 25, 40, 60];
export const EQUIPES = ['Vermelha', 'Azul', 'Amarela', 'Roxa'];
export const PONTOS = { voto: 1, verdade: 2, escreveu: 3, chefe: 3 };

const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const sortear = (n) => Math.floor(Math.random() * n);

export function embaralhar(lista) {
  const l = [...lista];
  for (let i = l.length - 1; i > 0; i--) {
    const j = sortear(i + 1);
    [l[i], l[j]] = [l[j], l[i]];
  }
  return l;
}

export const novoCodigo = () => Array.from({ length: 4 }, () => LETRAS[sortear(LETRAS.length)]).join('');

/** Deixa verdade e blefes com a mesma cara, para a pontuação não entregar quem é quem. */
export function arrumarTexto(texto) {
  const t = texto.replace(/\s+/g, ' ').trim().replace(/([^.])\.$/, '$1');
  return t.charAt(0).toLocaleUpperCase('pt-BR') + t.slice(1);
}

const comparavel = (texto) =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/^(os|as|um|uma|uns|umas|o|a) /, '');

// ---------- consultas ----------

export const jogadores = (sala) =>
  Object.entries(sala.jogadores ?? {}).map(([id, j]) => ({ id, ...j })).sort((a, b) => a.ordem - b.ordem);

export const emEquipes = (sala) => sala.config.equipes > 0;
export const escritores = (sala) => jogadores(sala).filter((j) => j.id !== sala.rodada.chefe);
export const respostas = (sala) => sala.rodada?.respostas ?? {};
export const votos = (sala) => sala.rodada?.votos ?? {};

export function proximoChefe(sala) {
  const todos = jogadores(sala);
  return todos.find((j) => j.ordem > (sala.rodada?.ordemChefe ?? 0)) ?? todos[0];
}

/** Uma opção é bloqueada para quem a escreveu e, em equipes, para os colegas. */
export function opcaoBloqueada(sala, pid, opcao) {
  const eu = sala.jogadores[pid];
  return Object.keys(opcao.autores ?? {}).some(
    (a) => a === pid || (emEquipes(sala) && sala.jogadores[a]?.equipe === eu?.equipe));
}

/** Vota quem não é chefe, não escreveu a verdade e tem algum blefe alheio para cair. */
export const eleitores = (sala) =>
  escritores(sala).filter((j) =>
    !respostas(sala)[j.id]?.certa &&
    (sala.rodada.lista ?? []).some((o) => !o.verdade && !opcaoBloqueada(sala, j.id, o)));

/** O que falta para poder começar, ou null se está tudo certo. */
export function impedimento(sala) {
  const todos = jogadores(sala);
  if (!emEquipes(sala)) return todos.length < 3 ? 'Precisa de pelo menos 3 pessoas.' : null;
  for (let e = 0; e < sala.config.equipes; e++) {
    if (todos.filter((j) => j.equipe === e).length < 2) return 'Cada equipe precisa de pelo menos 2 pessoas.';
  }
  return null;
}

export function classificacao(sala) {
  const linhas = emEquipes(sala)
    ? Array.from({ length: sala.config.equipes }, (_, e) => {
        const membros = jogadores(sala).filter((j) => j.equipe === e);
        return {
          id: `e${e}`, equipe: e, nome: `Equipe ${EQUIPES[e]}`, membros,
          pontos: sala.pontosEquipe?.[`e${e}`] ?? 0,
          ganho: membros.reduce((s, j) => s + totalGanho(sala, j.id), 0),
        };
      })
    : jogadores(sala).map((j) => ({ ...j, ganho: totalGanho(sala, j.id) }));
  return linhas.sort((a, b) => b.pontos - a.pontos);
}

export const totalGanho = (sala, pid) =>
  Object.values(sala.rodada?.ganhos?.[pid] ?? {}).reduce((a, b) => a + b, 0);

/** Vence quem chega à meta sozinho na frente. Com empate, joga-se mais uma rodada. */
export function vencedor(sala) {
  const [primeiro, segundo] = classificacao(sala);
  if (!primeiro || primeiro.pontos < sala.config.meta) return null;
  return segundo && segundo.pontos === primeiro.pontos ? null : primeiro;
}

export function empateNaMeta(sala) {
  const [a, b] = classificacao(sala);
  return Boolean(a && b && a.pontos >= sala.config.meta && a.pontos === b.pontos);
}

/** Ordem da revelação: blefes votados, do menos ao mais votado, e a verdade por último. */
export function passosDaRevelacao(sala) {
  const lista = sala.rodada.lista.map((o, i) => ({
    ...o, indice: i,
    autores: Object.keys(o.autores ?? {}),
    votantes: Object.keys(votos(sala)).filter((p) => votos(sala)[p] === i),
  }));
  const blefes = lista.filter((o) => !o.verdade);
  return {
    votados: blefes.filter((o) => o.votantes.length).sort((a, b) => a.votantes.length - b.votantes.length),
    ignorados: blefes.filter((o) => !o.votantes.length),
    verdade: lista.find((o) => o.verdade),
  };
}

// ---------- sala ----------

export function novaSala({ pid, nome, agora, usadas = {} }) {
  return {
    criadaEm: agora, fase: 'espera', anfitriao: pid, usadas,
    config: { meta: 25, equipes: 0 },
    jogadores: { [pid]: { nome, ordem: 1, pontos: 0, equipe: 0 } },
  };
}

function menorEquipe(sala) {
  const n = Math.max(sala.config.equipes, 1);
  const contagem = Array.from({ length: n }, (_, e) => jogadores(sala).filter((j) => j.equipe === e).length);
  return contagem.indexOf(Math.min(...contagem));
}

export function nomeEmUso(sala, nome) {
  return jogadores(sala).find((j) => comparavel(j.nome) === comparavel(nome) || j.nome === nome);
}

export function entrar(sala, pid, nome) {
  if (sala.jogadores?.[pid] || nomeEmUso(sala, nome)) return undefined;
  const ordem = Math.max(0, ...jogadores(sala).map((j) => j.ordem)) + 1;
  sala.jogadores = { ...sala.jogadores, [pid]: { nome, ordem, pontos: 0, equipe: menorEquipe(sala) } };
  return sala;
}

export function remover(sala, pid) {
  if (!sala.jogadores?.[pid]) return undefined;
  const eraChefe = sala.rodada?.chefe === pid;
  delete sala.jogadores[pid];
  if (sala.presenca) delete sala.presenca[pid];
  const resto = jogadores(sala);
  if (sala.anfitriao === pid && resto.length) sala.anfitriao = resto[0].id;
  if (['escrita', 'conferencia'].includes(sala.fase) && sala.rodada.respostas) delete sala.rodada.respostas[pid];
  if (sala.rodada?.votos) delete sala.rodada.votos[pid];
  if (eraChefe && !['espera', 'placar', 'fim'].includes(sala.fase)) return anularRodada(sala);
  if (sala.fase === 'escrita') return talvezFecharEscrita(sala);
  if (sala.fase === 'votacao') return talvezFecharVotacao(sala);
  return sala;
}

export function configurar(sala, mudanca) {
  if (sala.fase !== 'espera') return undefined;
  const antes = sala.config.equipes;
  sala.config = { ...sala.config, ...mudanca };
  if (sala.config.equipes !== antes) {
    jogadores(sala).forEach((j, i) => { sala.jogadores[j.id].equipe = i % Math.max(sala.config.equipes, 1); });
  }
  return sala;
}

export function trocarEquipe(sala, pid, equipe) {
  if (sala.fase !== 'espera' || !sala.jogadores[pid] || equipe >= sala.config.equipes) return undefined;
  sala.jogadores[pid].equipe = equipe;
  return sala;
}

export function voltarParaEspera(sala) {
  for (const j of Object.values(sala.jogadores)) j.pontos = 0;
  delete sala.pontosEquipe;
  delete sala.rodada;
  sala.fase = 'espera';
  return sala;
}

// ---------- rodada ----------

function sortearOpcoes(sala, banco) {
  let livres = banco.filter((p) => !sala.usadas?.[p.id]);
  if (livres.length < 3) {
    sala.usadas = {};
    livres = banco;
  }
  return embaralhar(livres).slice(0, 3)
    .map(({ id, pergunta, resposta, curiosidade = '' }) => ({ id, pergunta, resposta, curiosidade }));
}

function novaRodada(sala, banco) {
  const chefe = proximoChefe(sala);
  sala.rodada = {
    numero: (sala.rodada?.numero ?? 0) + 1,
    chefe: chefe.id, ordemChefe: chefe.ordem,
    opcoes: sortearOpcoes(sala, banco),
  };
  sala.fase = 'escolha';
  return sala;
}

export function comecar(sala, banco) {
  if (sala.fase !== 'espera' || impedimento(sala)) return undefined;
  return novaRodada(sala, banco);
}

export function sortearOutras(sala, banco) {
  if (sala.fase !== 'escolha') return undefined;
  sala.rodada.opcoes = sortearOpcoes(sala, banco);
  return sala;
}

export function escolher(sala, id) {
  const pergunta = sala.fase === 'escolha' && sala.rodada.opcoes.find((o) => o.id === id);
  if (!pergunta) return undefined;
  sala.rodada.pergunta = pergunta;
  sala.usadas = { ...sala.usadas, [id]: true };
  delete sala.rodada.opcoes;
  sala.fase = 'escrita';
  return sala;
}

export function responder(sala, pid, texto) {
  texto = arrumarTexto(texto).slice(0, MAX_RESPOSTA);
  if (sala.fase !== 'escrita' || !texto || pid === sala.rodada.chefe || !sala.jogadores[pid]) return undefined;
  const certa = comparavel(texto) === comparavel(sala.rodada.pergunta.resposta);
  sala.rodada.respostas = { ...sala.rodada.respostas, [pid]: { texto, certa } };
  return talvezFecharEscrita(sala);
}

function talvezFecharEscrita(sala) {
  const quem = escritores(sala);
  if (quem.length && quem.every((j) => respostas(sala)[j.id])) sala.fase = 'conferencia';
  return sala;
}

export function fecharEscrita(sala) {
  if (sala.fase !== 'escrita' || !Object.keys(respostas(sala)).length) return undefined;
  sala.fase = 'conferencia';
  return sala;
}

export function marcarCerta(sala, pid, certa) {
  if (sala.fase !== 'conferencia' || !respostas(sala)[pid]) return undefined;
  sala.rodada.respostas[pid].certa = certa;
  return sala;
}

export function montarLeitura(sala) {
  if (sala.fase !== 'conferencia') return undefined;
  const lista = [{ texto: arrumarTexto(sala.rodada.pergunta.resposta), verdade: true }];
  const porTexto = new Map();
  for (const [pid, r] of Object.entries(respostas(sala))) {
    if (r.certa) continue;
    // Blefes iguais viram uma opção só, e cada autor recebe os votos.
    const chave = comparavel(r.texto) || r.texto;
    if (!porTexto.has(chave)) {
      const opcao = { texto: r.texto, verdade: false, autores: {} };
      porTexto.set(chave, opcao);
      lista.push(opcao);
    }
    porTexto.get(chave).autores[pid] = true;
  }
  sala.rodada.lista = embaralhar(lista);
  sala.fase = 'leitura';
  return sala;
}

export function abrirVotacao(sala) {
  if (sala.fase !== 'leitura') return undefined;
  sala.fase = 'votacao';
  return talvezFecharVotacao(sala);
}

export function votar(sala, pid, indice) {
  const opcao = sala.fase === 'votacao' && sala.rodada.lista[indice];
  if (!opcao || opcaoBloqueada(sala, pid, opcao) || !eleitores(sala).some((j) => j.id === pid)) return undefined;
  sala.rodada.votos = { ...sala.rodada.votos, [pid]: indice };
  return talvezFecharVotacao(sala);
}

function talvezFecharVotacao(sala) {
  return eleitores(sala).every((j) => votos(sala)[j.id] !== undefined) ? revelar(sala) : sala;
}

export function fecharVotacao(sala) {
  if (sala.fase !== 'votacao' || !Object.keys(votos(sala)).length) return undefined;
  return revelar(sala);
}

export function calcularGanhos(sala) {
  const ganhos = {};
  const somar = (pid, motivo, n) => {
    if (!sala.jogadores[pid]) return;
    ganhos[pid] ??= {};
    ganhos[pid][motivo] = (ganhos[pid][motivo] ?? 0) + n;
  };
  for (const [pid, r] of Object.entries(respostas(sala))) if (r.certa) somar(pid, 'escreveu', PONTOS.escreveu);
  let alguemAcertou = false;
  for (const [pid, i] of Object.entries(votos(sala))) {
    const opcao = sala.rodada.lista[i];
    if (opcao.verdade) {
      alguemAcertou = true;
      somar(pid, 'verdade', PONTOS.verdade);
    } else {
      for (const autor of Object.keys(opcao.autores)) somar(autor, 'votos', PONTOS.voto);
    }
  }
  if (Object.keys(votos(sala)).length && !alguemAcertou) somar(sala.rodada.chefe, 'chefe', PONTOS.chefe);
  return ganhos;
}

function revelar(sala) {
  sala.rodada.ganhos = calcularGanhos(sala);
  sala.rodada.passo = 0;
  sala.fase = 'revelacao';
  return sala;
}

/** Mostra o próximo passo. Depois da verdade, soma os pontos e vai para o placar. */
export function avancarRevelacao(sala, passoAtual) {
  if (sala.fase !== 'revelacao' || sala.rodada.passo !== passoAtual) return undefined;
  const ultimo = passosDaRevelacao(sala).votados.length + 1;
  if (passoAtual < ultimo) {
    sala.rodada.passo = passoAtual + 1;
    return sala;
  }
  for (const j of jogadores(sala)) {
    const n = totalGanho(sala, j.id);
    sala.jogadores[j.id].pontos += n;
    if (emEquipes(sala)) {
      const e = `e${j.equipe}`;
      sala.pontosEquipe = { ...sala.pontosEquipe, [e]: (sala.pontosEquipe?.[e] ?? 0) + n };
    }
  }
  sala.fase = vencedor(sala) ? 'fim' : 'placar';
  return sala;
}

export function proximaRodada(sala, banco) {
  if (sala.fase !== 'placar') return undefined;
  return novaRodada(sala, banco);
}

/** Encerra a rodada sem pontos, por exemplo quando o chefe sumiu. */
export function anularRodada(sala) {
  if (['espera', 'placar', 'fim'].includes(sala.fase)) return undefined;
  const { numero, ordemChefe } = sala.rodada;
  sala.rodada = { numero, ordemChefe };
  sala.fase = 'placar';
  return sala;
}
