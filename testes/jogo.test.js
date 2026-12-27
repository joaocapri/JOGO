import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as j from '../js/jogo.js';

const banco = JSON.parse(readFileSync(new URL('../perguntas.json', import.meta.url)));

function salaCom(n, config = {}) {
  let s = j.novaSala({ pid: 'p1', nome: 'P1', agora: 1 });
  for (let i = 2; i <= n; i++) s = j.entrar(s, `p${i}`, `P${i}`);
  return j.configurar(s, config);
}

function ateVotacao(s, textos) {
  s = j.escolher(s, s.rodada.opcoes[0].id);
  for (const [pid, t] of Object.entries(textos)) s = j.responder(s, pid, t);
  if (s.fase === 'escrita') s = j.fecharEscrita(s);
  return j.abrirVotacao(j.montarLeitura(s));
}

const indiceDe = (s, autor) => s.rodada.lista.findIndex((o) => (autor ? o.autores?.[autor] : o.verdade));

function ateOFim(s) {
  while (s.fase === 'revelacao') s = j.avancarRevelacao(s, s.rodada.passo);
  return s;
}

test('banco de perguntas tem o formato combinado', () => {
  assert.ok(banco.length >= 3);
  assert.equal(new Set(banco.map((p) => p.id)).size, banco.length);
  for (const p of banco) {
    assert.match(p.id, /^[a-z0-9-]{1,60}$/);
    assert.ok(p.pergunta && p.pergunta.length <= 600, p.id);
    assert.ok(p.resposta && p.resposta.length <= j.MAX_RESPOSTA, p.id);
    assert.ok((p.curiosidade ?? '').length <= 600, p.id);
  }
});

test('pontos: voto recebido vale 1 e votar na verdade vale 2', () => {
  let s = j.comecar(salaCom(4), banco);
  assert.equal(s.rodada.chefe, 'p1');
  s = ateVotacao(s, { p2: 'blefe dois', p3: 'blefe três', p4: 'blefe quatro' });
  s = j.votar(s, 'p2', indiceDe(s));
  s = j.votar(s, 'p3', indiceDe(s, 'p2'));
  assert.equal(s.fase, 'votacao');
  s = j.votar(s, 'p4', indiceDe(s, 'p2'));
  assert.equal(s.fase, 'revelacao');
  s = ateOFim(s);
  assert.deepEqual(j.jogadores(s).map((x) => x.pontos), [0, 4, 0, 0]);
  assert.equal(j.proximaRodada(s, banco).rodada.chefe, 'p2');
});

test('chefe ganha 3 quando ninguém vota na verdade', () => {
  let s = ateVotacao(j.comecar(salaCom(3), banco), { p2: 'aa', p3: 'bb' });
  s = j.votar(s, 'p2', indiceDe(s, 'p3'));
  s = ateOFim(j.votar(s, 'p3', indiceDe(s, 'p2')));
  assert.deepEqual(j.jogadores(s).map((x) => x.pontos), [3, 1, 1]);
});

test('chefe também blefa, recebe votos e não vota', () => {
  let s = j.comecar(salaCom(3), banco);
  s = j.escolher(s, s.rodada.opcoes[0].id);
  s = j.responder(j.responder(s, 'p2', 'aa'), 'p3', 'bb');
  assert.equal(s.fase, 'escrita');
  s = j.responder(s, 'p1', 'cc');
  assert.equal(s.fase, 'conferencia');
  s = j.abrirVotacao(j.montarLeitura(s));
  assert.equal(j.votar(structuredClone(s), 'p1', indiceDe(s, 'p2')), undefined);
  s = j.votar(s, 'p2', indiceDe(s, 'p1'));
  s = ateOFim(j.votar(s, 'p3', indiceDe(s)));
  assert.deepEqual(j.jogadores(s).map((x) => x.pontos), [1, 0, 2]);
});

test('arquivos do site usam a mesma versão, para o celular não misturar antigos e novos', () => {
  const ler = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const arquivos = ['index.html', 'js/app.js', 'js/banco.js', 'js/bichos.js'];
  const versoes = arquivos.flatMap((f) => [...ler(f).matchAll(/\?v=(\d+)/g)].map((m) => m[1]));
  for (const f of arquivos) assert.doesNotMatch(ler(f), /from '[^']+\.js'(?<!config\.js')/, `${f} importa sem versão`);
  assert.equal(new Set(versoes).size, 1);
});

test('quem escreve a verdade ganha 3, sai da lista e não vota', () => {
  let s = j.comecar(salaCom(4), banco);
  const verdade = s.rodada.opcoes[0].resposta;
  s = ateVotacao(s, { p2: ` ${verdade.toUpperCase()}. `, p3: 'bb', p4: 'cc' });
  assert.equal(s.rodada.lista.length, 3);
  assert.equal(j.votar(structuredClone(s), 'p2', 0), undefined);
  s = j.votar(s, 'p3', indiceDe(s));
  s = ateOFim(j.votar(s, 'p4', indiceDe(s)));
  assert.deepEqual(j.jogadores(s).map((x) => x.pontos), [0, 3, 2, 2]);
});

test('se todos escrevem a verdade, não há votação nem bônus do chefe', () => {
  let s = j.comecar(salaCom(3), banco);
  const v = s.rodada.opcoes[0].resposta;
  s = ateOFim(ateVotacao(s, { p2: v, p3: v }));
  assert.deepEqual(j.jogadores(s).map((x) => x.pontos), [0, 3, 3]);
});

test('blefes iguais viram uma opção e os dois autores pontuam', () => {
  let s = ateVotacao(j.comecar(salaCom(4), banco), { p2: 'Um pato', p3: 'pato', p4: 'cc' });
  assert.equal(s.rodada.lista.length, 3);
  assert.equal(j.votar(structuredClone(s), 'p2', indiceDe(s, 'p3')), undefined);
  s = j.votar(s, 'p4', indiceDe(s, 'p2'));
  s = j.votar(s, 'p2', indiceDe(s, 'p4'));
  s = ateOFim(j.votar(s, 'p3', indiceDe(s)));
  assert.deepEqual(j.jogadores(s).map((x) => x.pontos), [0, 1, 3, 1]);
});

test('em equipes não se vota no blefe do colega e os pontos somam', () => {
  let s = j.comecar(salaCom(4, { equipes: 2 }), banco); // p1 e p3 contra p2 e p4
  s = ateVotacao(s, { p2: 'aa', p3: 'bb', p4: 'cc' });
  assert.equal(j.votar(structuredClone(s), 'p2', indiceDe(s, 'p4')), undefined);
  s = j.votar(s, 'p2', indiceDe(s, 'p3'));
  s = j.votar(s, 'p4', indiceDe(s));
  s = ateOFim(j.votar(s, 'p3', indiceDe(s, 'p4')));
  assert.deepEqual(s.pontosEquipe, { e0: 1, e1: 3 });
});

test('partida só acaba com alguém sozinho na frente na meta', () => {
  const s = salaCom(3, { meta: 15 });
  s.jogadores.p1.pontos = 15;
  s.jogadores.p2.pontos = 15;
  assert.equal(j.vencedor(s), null);
  assert.ok(j.empateNaMeta(s));
  s.jogadores.p2.pontos = 16;
  assert.equal(j.vencedor(s).id, 'p2');
});

test('sair no meio não trava a rodada', () => {
  let s = j.comecar(salaCom(4), banco);
  s = j.escolher(s, s.rodada.opcoes[0].id);
  s = j.responder(s, 'p2', 'aa');
  s = j.responder(s, 'p3', 'bb');
  s = j.responder(s, 'p1', 'dd');
  assert.equal(s.fase, 'escrita');
  assert.equal(j.remover(structuredClone(s), 'p4').fase, 'conferencia');
  s = j.remover(s, 'p1');
  assert.equal(s.fase, 'placar');
  assert.equal(s.anfitriao, 'p2');
  assert.equal(j.proximaRodada(s, banco).rodada.chefe, 'p2');
});

test('não repete pergunta até o banco acabar', () => {
  let s = j.comecar(salaCom(3), banco);
  const vistas = new Set();
  for (let i = 0; i < banco.length - 2; i++) {
    const id = s.rodada.opcoes[0].id;
    assert.ok(!vistas.has(id));
    vistas.add(id);
    s = j.proximaRodada(j.anularRodada(j.escolher(s, id)), banco);
  }
  assert.equal(s.rodada.opcoes.length, 3);
});

test('não começa com pouca gente', () => {
  assert.equal(j.comecar(salaCom(2), banco), undefined);
  assert.equal(j.comecar(salaCom(3, { equipes: 2 }), banco), undefined);
});

const duelo = (config = {}) => j.comecar(salaCom(2, { equipes: j.DUELO, ...config }), banco);

test('duelo: cada um com sua pergunta, lê um de cada vez, e os 2 pontos vão para quem descobriu ou enganou', () => {
  let s = duelo();
  assert.notEqual(s.rodada.opcoes.p1.id, s.rodada.opcoes.p2.id);
  s = j.enviarBlefes(s, 'p1', ['aa', 'bb']);
  assert.equal(s.fase, 'dEscrita');
  s = j.enviarBlefes(s, 'p2', ['cc', 'dd']);
  assert.equal(s.rodada.lista.length, 3);
  assert.equal(j.votarDuelo(structuredClone(s), 'p1', 0), undefined);
  s = j.votarDuelo(s, 'p2', indiceDe(s, 'p1')); // p2 cai
  assert.equal(j.avancarDuelo(structuredClone(s), 1), undefined);
  s = j.avancarDuelo(s, 0);
  assert.equal(s.rodada.chefe, 'p2');
  assert.equal(s.rodada.votos, undefined);
  s = j.avancarDuelo(j.votarDuelo(s, 'p1', indiceDe(s)), 1); // p1 descobre
  assert.equal(s.fase, 'placar');
  assert.deepEqual(j.jogadores(s).map((x) => x.pontos), [4, 0]);
  assert.equal(j.proximaRodada(s, banco).rodada.chefe, 'p2');
});

test('duelo recusa mentira vazia, repetida ou igual à verdade', () => {
  const s = duelo();
  const { resposta } = s.rodada.opcoes.p1;
  for (const ruim of [['aa', ' '], ['aa', 'AA.'], [resposta.toUpperCase(), 'bb']]) {
    assert.equal(j.enviarBlefes(structuredClone(s), 'p1', ruim), undefined);
  }
});

test('duelo troca a pergunta só antes de enviar, sem repetir as que estão em jogo', () => {
  let s = duelo();
  const antes = Object.values(s.rodada.opcoes).map((o) => o.id);
  s = j.trocarPergunta(s, 'p1', banco);
  assert.ok(!antes.includes(s.rodada.opcoes.p1.id));
  s = j.enviarBlefes(s, 'p1', ['aa', 'bb']);
  assert.equal(j.trocarPergunta(s, 'p1', banco), undefined);
});

test('duelo é para exatamente 2 e muda a meta sugerida', () => {
  assert.equal(j.comecar(salaCom(3, { equipes: j.DUELO }), banco), undefined);
  assert.equal(salaCom(2, { equipes: j.DUELO }).config.meta, 10);
  assert.equal(j.configurar(salaCom(2, { equipes: j.DUELO }), { equipes: 0 }).config.meta, 25);
  let s = duelo();
  assert.equal(j.entrar(structuredClone(s), 'p3', 'P3'), undefined);
  s = j.remover(s, 'p2');
  assert.equal(s.fase, 'placar');
  assert.equal(j.proximaRodada(structuredClone(s), banco), undefined);
  assert.equal(j.entrar(s, 'p3', 'P3').jogadores.p3.nome, 'P3');
});
