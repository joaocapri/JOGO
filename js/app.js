import { html, render, nothing, qrcode } from '../vendor/libs.js?v=2';
import * as jogo from './jogo.js?v=2';
import * as banco from './banco.js?v=2';

const raiz = document.getElementById('app');
const guardado = {
  ler: (k, padrao) => { try { return JSON.parse(localStorage.getItem(k)) ?? padrao; } catch { return padrao; } },
  gravar: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* aba privada */ } },
};

// Estado só deste celular. O que é de todos fica em `sala`.
let codigo = null;
let pid = null;
let sala = undefined; // undefined: carregando; null: não existe
let conectado = true;
let jaConectou = false;
let perguntas = [];
let pararDeOuvir = null;
let aviso = '';
let ocupado = false;
let menuAberto = false;
let editando = false;
let rascunho = { chave: '', texto: '' };
let votoTocado = null;
let homonimo = null;
let nomeDigitado = guardado.ler('nome', '');
let codigoDigitado = '';
let telaAnterior = '';

const chaveDaRodada = () => `${codigo}:${sala?.rodada?.numero ?? 0}`;
const nomeDe = (id) => sala.jogadores?.[id]?.nome ?? 'Quem saiu';
const nomes = (ids) => new Intl.ListFormat('pt-BR').format(ids.map(nomeDe));
const online = (id) => Boolean(sala.presenca?.[id]);
/** Quem comanda uma etapa; se essa pessoa caiu, qualquer um pode tocar a partida. */
const comanda = (id) => pid === id || !online(id);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// ---------- ações ----------

async function tentar(fn) {
  if (ocupado) return;
  ocupado = true;
  aviso = '';
  desenhar();
  // Sem resposta em alguns segundos, a conexão pode ter morrido sem avisar.
  const demora = setTimeout(() => {
    aviso = 'A internet está lenta. Tentando de novo…';
    banco.reconectar();
    desenhar();
  }, 5000);
  try {
    await fn();
    if (aviso.startsWith('A internet')) aviso = '';
  } catch (e) {
    console.error(e);
    aviso = 'Não deu para enviar. Confira a internet e tente de novo.';
  }
  clearTimeout(demora);
  ocupado = false;
  desenhar();
}

const agir = (acao, ...args) => tentar(() => banco.agir(codigo, (s) => acao(s, ...args)));

function lerNome() {
  const nome = nomeDigitado.replace(/\s+/g, ' ').trim().slice(0, jogo.MAX_NOME);
  if (!nome) aviso = 'Escreva seu nome primeiro.';
  else guardado.gravar('nome', nome);
  return nome;
}

const novoPid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

function criarSala(e) {
  e.preventDefault();
  const nome = lerNome();
  if (!nome) return desenhar();
  tentar(async () => {
    const id = novoPid();
    const usadas = Object.fromEntries(guardado.ler('vistas', []).map((v) => [v, true]));
    for (let i = 0; i < 5; i++) {
      const c = jogo.novoCodigo();
      if (await banco.criar(c, jogo.novaSala({ pid: id, nome, agora: Date.now(), usadas }))) {
        guardado.gravar(`sala:${c}`, id);
        location.hash = c;
        return;
      }
    }
    aviso = 'Não consegui criar a sala. Tente de novo.';
  });
}

function irParaSala(e) {
  e.preventDefault();
  const c = codigoDigitado.trim().toUpperCase();
  if (/^[A-Z]{4}$/.test(c)) location.hash = c;
  else { aviso = 'O código tem 4 letras.'; desenhar(); }
}

function assumir(id) {
  pid = id;
  homonimo = null;
  guardado.gravar(`sala:${codigo}`, id);
  return banco.marcarPresenca(codigo, id);
}

function entrarNaSala(e) {
  e.preventDefault();
  const nome = lerNome();
  if (!nome) return desenhar();
  tentar(async () => {
    const id = novoPid();
    if (await banco.agir(codigo, (s) => jogo.entrar(s, id, nome))) return assumir(id);
    const igual = jogo.nomeEmUso(sala, nome);
    if (igual && !online(igual.id)) homonimo = igual;
    else aviso = 'Já tem alguém com esse nome na sala. Escolha outro.';
  });
}

function sair() {
  if (!confirm('Sair da sala? Seus pontos somem.')) return;
  tentar(async () => {
    const id = pid;
    pid = null;
    menuAberto = false;
    await banco.sairDaPresenca(codigo, id);
    await banco.agir(codigo, (s) => jogo.remover(s, id));
    localStorage.removeItem(`sala:${codigo}`);
    location.hash = '';
  });
}

async function convidar() {
  const url = `${location.origin}${location.pathname}#${codigo}`;
  try {
    if (navigator.share) await navigator.share({ title: 'Blefopédia', text: `Entra na sala ${codigo}`, url });
    else {
      await navigator.clipboard.writeText(url);
      aviso = 'Link copiado.';
      desenhar();
    }
  } catch { /* a pessoa fechou o compartilhamento */ }
}

function enviarResposta(e) {
  e.preventDefault();
  if (!rascunho.texto.trim()) { aviso = 'Escreva alguma coisa antes de enviar.'; return desenhar(); }
  tentar(async () => {
    if (await banco.agir(codigo, (s) => jogo.responder(s, pid, rascunho.texto))) editando = false;
    else aviso = 'O chefe já seguiu sem esperar. Você vota nesta rodada mesmo assim.';
  });
}

// ---------- peças ----------

const PASSOS = ['Escolher', 'Escrever', 'Ler', 'Votar', 'Revelar'];
const PASSO_DA_FASE = { escolha: 0, escrita: 1, conferencia: 2, leitura: 2, votacao: 3, revelacao: 4 };
const CORES = ['#c93620', '#1f6f8b', '#8a5a00', '#7a4b94', '#2d7a4f', '#b0386b', '#3f58a8', '#6b5344'];

const emRodada = () => sala.fase in PASSO_DA_FASE;

const topo = () => html`
  <header class="topo">
    <span class="codigo">Sala ${codigo}</span>
    ${emRodada() && sala.rodada.chefe === pid ? html`<span class="papel">Você é o chefe</span>` : nothing}
    <button class="menu" @click=${() => { menuAberto = true; desenhar(); }}>Menu</button>
  </header>
  ${emRodada() ? html`<ol class="passos" aria-label="Etapas da rodada">${PASSOS.map((nome, i) => {
    const agora = PASSO_DA_FASE[sala.fase];
    return html`<li class=${i < agora ? 'feito' : ''} aria-current=${i === agora ? 'step' : nothing}>${nome}</li>`;
  })}</ol>` : nothing}`;

const tela = (classe, corpo, acao = nothing) => html`
  <div class="tela ${classe}">
    ${pid && sala?.jogadores?.[pid] ? topo() : nothing}
    ${conectado ? nothing : html`<p class="faixa" role="status">Sem conexão. Tentando voltar…</p>`}
    <main>${corpo}</main>
    ${aviso || acao !== nothing ? html`<footer>
      ${aviso ? html`<p class="aviso" role="alert">${aviso}</p>` : nothing}${acao}</footer>` : nothing}
  </div>`;

const botao = (texto, acao, { classe = '', desligado = false } = {}) => html`
  <button class="botao ${classe}" ?disabled=${desligado || ocupado} @click=${acao}>${texto}</button>`;

/** Abre cada tela dizendo o que a pessoa faz agora. */
const tarefa = (titulo, explicacao) => html`
  <section class="tarefa"><h1>${titulo}</h1>${explicacao ? html`<p>${explicacao}</p>` : nothing}</section>`;

const verbete = (p) => html`<section class="verbete"><h2>${p.pergunta}</h2></section>`;

const avatar = (j) => html`<i class="avatar" style="--cor:${CORES[(j.ordem - 1) % CORES.length]}" aria-hidden="true">${[...j.nome][0].toLocaleUpperCase('pt-BR')}</i>`;

/** Mostra quem já fez a parte dele e quem ainda falta. */
const progresso = (lista, feitos, verbo) => {
  const n = lista.filter((j) => feitos[j.id] !== undefined).length;
  return html`<section class="progresso">
    <p><strong>${n} de ${lista.length}</strong> ${verbo}</p>
    <ul>${lista.map((j) => {
      const fez = feitos[j.id] !== undefined;
      return html`<li class=${fez ? 'fez' : ''}>${avatar(j)}<span>${j.nome}</span>
        <small>${fez ? 'pronto' : online(j.id) ? 'falta' : 'sem conexão'}</small></li>`;
    })}</ul></section>`;
};

const marcaEquipe = (e) => html`<i class="cor cor${e}" aria-hidden="true"></i>`;

const comoJoga = () => html`<section class="regras"><h2>Como se joga</h2>
  <ol>
    <li><b>Escrever.</b> Aparece uma pergunta estranha. Todos inventam uma resposta que pareça verdade, até o chefe da rodada.</li>
    <li><b>Ler.</b> O chefe lê todas em voz alta, com um número para cada. A verdadeira está no meio.</li>
    <li><b>Votar.</b> Os outros votam no número que acham que é a verdade.</li>
    <li><b>Revelar.</b> O jogo mostra quem enganou quem. Na próxima rodada, o chefe muda.</li>
  </ol>
  <ul class="tabela-pontos">
    <li><b>+${jogo.PONTOS.voto}</b> por pessoa que cair na sua mentira</li>
    <li><b>+${jogo.PONTOS.verdade}</b> se você votar na verdade</li>
    <li><b>+${jogo.PONTOS.escreveu}</b> se você escrever a própria verdade</li>
    <li><b>+${jogo.PONTOS.chefe}</b> para o chefe, se ninguém votar na verdade</li>
  </ul></section>`;

// ---------- telas fora da partida ----------

const lombadas = html`<div class="lombadas" role="img" aria-label="Blefopédia">
  ${['BLE', 'FO', 'PÉ', 'DIA'].map((s, i) => html`<div class="lombada l${i}"><b>${s}</b><span>${i + 1}</span></div>`)}</div>`;

const campoNome = () => html`<label class="campo">Seu nome
  <input name="nome" maxlength=${jogo.MAX_NOME} autocomplete="off" .value=${nomeDigitado}
    @input=${(e) => { nomeDigitado = e.target.value; }}></label>`;

const inicio = () => tela('inicio', html`
  ${lombadas}
  <p class="lema">Perguntas que ninguém sabe responder. Ganha quem mentir melhor.</p>
  ${banco.configurado ? html`
    <form @submit=${criarSala}>${campoNome()}<button class="botao" ?disabled=${ocupado}>Criar sala</button></form>
    <form class="linha" @submit=${irParaSala}>
      <label class="campo">Código de uma sala
        <input name="codigo" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false"
          .value=${codigoDigitado} @input=${(e) => { codigoDigitado = e.target.value; }}></label>
      <button class="botao vazado">Entrar</button>
    </form>` : html`
    <p class="aviso">Falta ligar o banco de dados que sincroniza os celulares. O passo a passo está no README do projeto.</p>`}
  ${comoJoga()}`);

const salaInexistente = () => tela('inicio', html`${lombadas}
  <p class="lema">Não existe nenhuma sala ${codigo}. Confira o código com quem criou.</p>
  ${botao('Voltar ao início', () => { location.hash = ''; })}`);

const entrada = () => tela('inicio', html`${lombadas}
  <h1>Entrar na sala ${codigo}</h1>
  <p class="lema">${jogo.jogadores(sala).length ? `Já estão aqui: ${nomes(jogo.jogadores(sala).map((j) => j.id))}.` : 'A sala está vazia.'}</p>
  ${homonimo ? html`
    <p>${homonimo.nome} já está nesta partida, mas sem conexão. É você voltando?</p>
    ${botao('Sim, sou eu', () => tentar(() => assumir(homonimo.id)))}
    ${botao('Não, vou usar outro nome', () => { homonimo = null; desenhar(); }, { classe: 'vazado' })}` : html`
    <form @submit=${entrarNaSala}>${campoNome()}<button class="botao" ?disabled=${ocupado}>Entrar na sala</button></form>`}
  ${comoJoga()}`);

function codigoQr() {
  const q = qrcode(0, 'M');
  q.addData(`${location.origin}${location.pathname}#${codigo}`);
  q.make();
  return q.createDataURL(6, 12);
}

function espera() {
  const manda = comanda(sala.anfitriao);
  const { meta, equipes } = sala.config;
  const falta = jogo.impedimento(sala);
  const escolha = (rotulo, valor, atual, mudanca) => html`
    <button class="pilula" aria-pressed=${valor === atual} ?disabled=${!manda || ocupado}
      @click=${() => agir(jogo.configurar, mudanca)}>${rotulo}</button>`;
  const pessoa = (j) => html`<li class=${online(j.id) ? '' : 'ausente'}>${avatar(j)}<span>${j.nome}${j.id === pid ? ' (você)' : ''}</span></li>`;
  return tela('espera', html`
    ${tarefa(manda ? 'Chame a galera' : 'Você está na sala', manda
      ? 'Cada pessoa aponta a câmera do celular para o código, ou abre o link que você mandar.'
      : `${nomeDe(sala.anfitriao)} começa a partida quando todos entrarem.`)}
    <section class="convite">
      <img src=${codigoQr()} alt="QR code para entrar na sala" width="132" height="132">
      <div><p>Código da sala</p><strong>${codigo}</strong>
        ${botao('Mandar o link', convidar, { classe: 'vazado pequeno' })}</div>
    </section>
    <section><h2>Quem joga</h2>
      ${equipes ? html`<div class="equipes">${Array.from({ length: equipes }, (_, e) => html`
          <div class="equipe borda${e}"><h3>${jogo.EQUIPES[e]}</h3>
            <ul>${jogo.jogadores(sala).filter((j) => j.equipe === e).map(pessoa)}</ul>
            ${sala.jogadores[pid].equipe === e ? nothing
              : botao('Vir para cá', () => agir(jogo.trocarEquipe, pid, e), { classe: 'vazado pequeno' })}
          </div>`)}</div>`
        : html`<ul class="pessoas">${jogo.jogadores(sala).map(pessoa)}</ul>`}
    </section>
    <section><h2>Cada um por si ou em equipes?</h2>
      <div class="pilulas">${escolha('Cada um por si', 0, equipes, { equipes: 0 })}
        ${[2, 3, 4].map((n) => escolha(`${n} equipes`, n, equipes, { equipes: n }))}</div></section>
    <section><h2>Ganha quem chegar a</h2>
      <div class="pilulas">${jogo.METAS.map((n) => escolha(`${n} pontos`, n, meta, { meta: n }))}</div>
    </section>
    ${comoJoga()}`,
  manda
    ? html`${falta ? html`<p class="suave">${falta}</p>` : nothing}
        ${botao('Começar a partida', () => agir(jogo.comecar, perguntas), { desligado: Boolean(falta) })}`
    : falta ? html`<p class="suave">${falta}</p>` : nothing);
}

// ---------- telas da rodada ----------

const CORES_VOLUME = 4;

/**
 * A estante: cada resposta é um volume numerado. Quem vota só vê o número,
 * porque o jeito de escrever entregaria a verdade.
 */
function estante({ trancada }) {
  const n = sala.rodada.lista.length;
  const colunas = n <= 4 ? n : n <= 6 || n % 4 === 1 ? 3 : 4; // evita um volume sozinho na última prateleira
  return html`<div class="estante ${trancada ? 'trancada' : ''}" style="--colunas:${colunas}" role="group" aria-label="Números das respostas">
    ${sala.rodada.lista.map((o, i) => {
      const presa = jogo.opcaoBloqueada(sala, pid, o);
      const dono = o.autores?.[pid] ? 'sua' : 'da equipe';
      return html`<button class="volume v${i % CORES_VOLUME}" aria-pressed=${votoTocado === i}
        aria-label=${`Número ${i + 1}${presa ? `, ${dono}` : ''}`} ?disabled=${trancada || presa || ocupado}
        @click=${() => { votoTocado = i; desenhar(); }}><b>${i + 1}</b>${presa ? html`<small>${dono}</small>` : nothing}</button>`;
    })}</div>`;
}

const listaDoChefe = () => html`<ol class="ler">${sala.rodada.lista.map((o, i) => html`
  <li><b class="v${i % CORES_VOLUME}">${i + 1}</b><span>${o.texto}</span></li>`)}</ol>`;

function escolhaDaPergunta(chefe) {
  if (!chefe) {
    return tela('aguardar', html`${avatar(sala.jogadores[sala.rodada.chefe])}
      ${tarefa(`${nomeDe(sala.rodada.chefe)} é o chefe desta rodada`, 'Está escolhendo a pergunta, que já aparece aqui. Prepare a cara de pau.')}`);
  }
  return tela('chefe', html`
    ${tarefa('Escolha a pergunta', 'Toque na que deve render as melhores mentiras. Você também vai responder, então a verdade fica escondida por enquanto.')}
    ${sala.rodada.opcoes.map((o) => html`
      <button class="carta" ?disabled=${ocupado} @click=${() => agir(jogo.escolher, o.id)}>${o.pergunta}</button>`)}`,
  botao('Sortear outras três', () => agir(jogo.sortearOutras, perguntas), { classe: 'vazado' }));
}

function escrita(chefe) {
  const p = sala.rodada.pergunta;
  const quem = jogo.jogadores(sala);
  const feitas = jogo.respostas(sala);
  const minha = feitas[pid];
  const classe = chefe ? 'chefe' : 'jogador';
  if (minha && !editando) {
    return tela(classe, html`
      ${tarefa('Enviado! Agora espere os outros', chefe
        ? 'Quando todos enviarem, você vai ver a verdade e ler as respostas em voz alta.'
        : `Quando todos enviarem, ${nomeDe(sala.rodada.chefe)} vai ler as respostas em voz alta.`)}
      <section class="enviada"><p>Sua resposta</p><p class="texto">${minha.texto}</p>
        <button class="ligacao" @click=${() => { rascunho.texto = minha.texto; editando = true; desenhar(); }}>Mudar</button></section>
      ${progresso(quem, feitas, 'já enviaram')}`,
    chefe ? botao('Seguir sem quem falta', () => {
      if (confirm('Seguir agora? Quem não enviou fica sem resposta nesta rodada.')) agir(jogo.fecharEscrita);
    }, { classe: 'vazado' }) : nothing);
  }
  return tela(classe, html`
    ${chefe ? html`<p class="ordem">Leia a pergunta em voz alta para todos:</p>` : nothing}
    ${verbete(p)}
    <form id="responder" @submit=${enviarResposta}>
      <label class="campo"><span class="titulo-campo">Invente uma resposta que pareça verdade</span>
        <textarea rows="3" maxlength=${jogo.MAX_RESPOSTA} .value=${rascunho.texto}
          @input=${(e) => { rascunho.texto = e.target.value; guardado.gravar('rascunho', rascunho); }}></textarea></label>
      <p class="suave">Acha que sabe a verdade? Escreva: acertar vale ${jogo.PONTOS.escreveu} pontos.</p>
      <button class="botao" ?disabled=${ocupado}>Enviar</button>
    </form>`);
}

function conferencia(chefe) {
  const p = sala.rodada.pergunta;
  if (!chefe) {
    return tela('aguardar', html`${avatar(sala.jogadores[sala.rodada.chefe])}
      ${tarefa('Todos responderam', `${nomeDe(sala.rodada.chefe)} está conferindo se alguém acertou e já começa a ler. Guarde o celular e escute.`)}`);
  }
  const lista = Object.entries(jogo.respostas(sala));
  const n = lista.filter(([, r]) => r.certa).length;
  return tela('chefe', html`
    ${tarefa('Alguém acertou?', 'Só você está vendo a verdade. Compare com o que escreveram:')}
    <section class="segredo"><p>A verdade é</p><p class="texto">${p.resposta}</p></section>
    <p>Toque <strong>somente</strong> nas respostas que dizem a mesma coisa, mesmo com outras palavras. Se nenhuma disser, é só continuar.</p>
    <ul class="conferir">${lista.map(([id, r]) => html`<li>
      <button aria-pressed=${r.certa} ?disabled=${ocupado} @click=${() => agir(jogo.marcarCerta, id, !r.certa)}>
        <span>${r.texto}${id === pid ? html`<small>Sua resposta</small>` : nothing}</span>
        <em>${r.certa ? 'Acertou' : 'Mentira'}</em></button></li>`)}</ul>`,
  botao(n ? `${plural(n, 'pessoa acertou', 'pessoas acertaram')}, continuar` : 'Ninguém acertou, continuar',
    () => agir(jogo.montarLeitura)));
}

function leitura(chefe) {
  if (!chefe) {
    return tela('jogador', html`
      ${tarefa('Escute e guarde os números', `${nomeDe(sala.rodada.chefe)} está lendo em voz alta. Uma destas respostas é a verdade.`)}
      <p class="citacao">${sala.rodada.pergunta.pergunta}</p>
      ${estante({ trancada: true })}`,
    html`<p class="suave">A votação abre aqui quando a leitura acabar.</p>`);
  }
  return tela('chefe', html`
    ${tarefa('Leia em voz alta', 'Diga o número e depois a resposta, sem rir. Os outros não veem os textos: vão votar pelo número que ouvirem.')}
    <p class="citacao">${sala.rodada.pergunta.pergunta}</p>
    ${listaDoChefe()}`,
  botao('Já li todas, abrir a votação', () => agir(jogo.abrirVotacao)));
}

function votacao(chefe) {
  const eleitores = jogo.eleitores(sala);
  const votos = jogo.votos(sala);
  const voto = votos[pid];
  if (chefe) {
    return tela('chefe', html`
      ${tarefa('A votação está aberta', 'Os outros estão votando no celular. Se alguém esqueceu uma resposta, leia de novo.')}
      ${progresso(eleitores, votos, 'já votaram')}
      ${listaDoChefe()}`,
    Object.keys(votos).length ? botao('Encerrar sem quem falta', () => {
      if (confirm('Encerrar a votação agora?')) agir(jogo.fecharVotacao);
    }, { classe: 'vazado' }) : nothing);
  }
  if (voto !== undefined) {
    return tela('jogador', html`${tarefa(`Você votou no número ${voto + 1}`, 'Quando todos votarem, começa a revelação.')}
      ${progresso(eleitores, votos, 'já votaram')}`);
  }
  if (!eleitores.some((j) => j.id === pid)) {
    return tela('jogador', html`
      ${jogo.respostas(sala)[pid]?.certa
        ? tarefa('Você escreveu a verdade!', `São ${jogo.PONTOS.escreveu} pontos garantidos. Como já sabe a resposta, você não vota. Disfarce.`)
        : tarefa('Nesta rodada você não vota', 'Faltaram mentiras de outras pessoas, e só sobraria a verdade para você escolher.')}
      ${progresso(eleitores, votos, 'já votaram')}`);
  }
  return tela('jogador', html`
    ${tarefa('Qual número é a verdade?', 'Toque no número e confirme embaixo.')}
    <p class="citacao">${sala.rodada.pergunta.pergunta}</p>
    ${estante({ trancada: false })}`,
  botao(votoTocado === null ? 'Escolha um número' : `Votar no número ${votoTocado + 1}`,
    () => agir(jogo.votar, pid, votoTocado), { desligado: votoTocado === null }));
}

function revelacao(chefe) {
  const { passo, pergunta, ganhos = {} } = sala.rodada;
  const { votados, ignorados, verdade } = jogo.passosDaRevelacao(sala);
  const total = votados.length + 1;
  const manda = comanda(sala.rodada.chefe);
  const comando = (texto) => (manda ? botao(texto, () => agir(jogo.avancarRevelacao, passo))
    : html`<p class="suave">${nomeDe(sala.rodada.chefe)} toca para continuar.</p>`);
  const classe = chefe ? 'chefe' : 'jogador';
  const rostos = (ids) => html`<span class="rostos">${ids.map((id) => sala.jogadores[id] && avatar(sala.jogadores[id]))}</span>`;

  if (passo === 0) {
    return tela(classe, html`${tarefa('Todos votaram', chefe
      ? 'Vá revelando uma por uma. A verdade fica por último.' : 'Hora de descobrir quem enganou quem. Olhe para a tela.')}
      <p class="citacao">${pergunta.pergunta}</p>`, comando('Começar a revelação'));
  }
  if (passo < total) {
    const o = votados[passo - 1];
    return tela(classe, html`<section class="revelado blefe">
        <p class="cabeca"><b class="numero v${o.indice % CORES_VOLUME}">${o.indice + 1}</b><span class="carimbo">Mentira</span></p>
        <p class="texto">${o.texto}</p>
        <p class="quem">${rostos(o.autores)}<span>Inventada por <strong>${nomes(o.autores)}</strong></span></p>
        <p class="quem">${rostos(o.votantes)}<span>Enganou <strong>${nomes(o.votantes)}</strong></span></p></section>`,
    comando(passo + 1 === total ? 'Revelar a verdade' : 'Revelar a próxima'));
  }
  const escreveram = Object.keys(jogo.respostas(sala)).filter((id) => jogo.respostas(sala)[id].certa);
  return tela(classe, html`<section class="revelado verdade">
      <p class="cabeca"><b class="numero v${verdade.indice % CORES_VOLUME}">${verdade.indice + 1}</b><span class="carimbo">Verdade</span></p>
      <p class="citacao">${pergunta.pergunta}</p>
      <p class="texto">${verdade.texto}</p>${pergunta.curiosidade ? html`<p>${pergunta.curiosidade}</p>` : nothing}</section>
    <section class="resumo">
      ${verdade.votantes.length
        ? html`<p class="quem">${rostos(verdade.votantes)}<span>Votou na verdade: <strong>${nomes(verdade.votantes)}</strong></span></p>`
        : html`<p><strong>Ninguém votou na verdade.</strong>${ganhos[sala.rodada.chefe]?.chefe
            ? ` ${nomeDe(sala.rodada.chefe)} ganha ${jogo.PONTOS.chefe} pontos como chefe.` : ''}</p>`}
      ${escreveram.length ? html`<p class="quem">${rostos(escreveram)}<span>Escreveu a verdade: <strong>${nomes(escreveram)}</strong></span></p>` : nothing}
      ${ignorados.length ? html`<h2>Não enganaram ninguém</h2><ul>${ignorados.map((o) =>
        html`<li><b>${o.indice + 1}</b> ${o.texto} <small>${nomes(o.autores)}</small></li>`)}</ul>` : nothing}
    </section>`, comando('Ver o placar'));
}

const MOTIVOS = [
  ['verdade', () => 'votou na verdade'],
  ['votos', (n) => `enganou ${plural(n, 'pessoa', 'pessoas')}`],
  ['escreveu', () => 'escreveu a verdade'],
  ['chefe', () => 'chefe, e ninguém votou na verdade'],
];

function tabela() {
  const { meta } = sala.config;
  const porque = (id) => MOTIVOS.filter(([m]) => sala.rodada.ganhos?.[id]?.[m])
    .map(([m, texto]) => `+${sala.rodada.ganhos[id][m]} ${texto(sala.rodada.ganhos[id][m])}`).join(', ');
  return html`<ol class="placar">${jogo.classificacao(sala).map((l) => html`
    <li class=${l.id === pid ? 'eu' : ''}>
      <div class="nome">${l.membros ? marcaEquipe(l.equipe) : avatar(l)}<span>${l.nome}</span>
        ${l.ganho ? html`<em>+${l.ganho}</em>` : nothing}<strong>${l.pontos}</strong></div>
      <div class="barra"><i style="width:${Math.min(100, (l.pontos / meta) * 100)}%"></i></div>
      ${l.membros
        ? html`<small>${l.membros.map((j) => `${j.nome} +${jogo.totalGanho(sala, j.id)}`).join(' · ')}</small>`
        : porque(l.id) ? html`<small>${porque(l.id)}</small>` : nothing}
    </li>`)}</ol>`;
}

function placar() {
  const proximo = jogo.proximoChefe(sala);
  const eu = proximo.id === pid;
  const pode = jogo.jogadores(sala).length >= 3;
  return tela('jogador', html`
    ${tarefa('Placar', `Ganha quem chegar a ${sala.config.meta} pontos.`)}
    ${jogo.empateNaMeta(sala) ? html`<p class="ordem">Empate no topo! Mais uma rodada para decidir.</p>` : nothing}
    ${tabela()}`,
  !pode ? html`<p class="suave">Precisa de pelo menos 3 pessoas para continuar.</p>`
    : comanda(proximo.id)
      ? html`<p class="suave">${eu ? 'Agora o chefe é você.' : `${proximo.nome} é o próximo chefe, mas está sem conexão.`}</p>
          ${botao('Começar a próxima rodada', () => agir(jogo.proximaRodada, perguntas))}`
      : html`<p class="suave">${proximo.nome} é o próximo chefe e começa a rodada.</p>`);
}

function fim() {
  const v = jogo.classificacao(sala)[0];
  return tela('chefe fim', html`
    ${tarefa(`${v.nome} venceu!`, v.membros
      ? `${nomes(v.membros.map((j) => j.id))}: mentira em equipe.` : 'A maior autoridade em coisas que não existem.')}
    ${tabela()}`,
  comanda(sala.anfitriao) ? botao('Jogar de novo', () => agir(jogo.voltarParaEspera))
    : html`<p class="suave">${nomeDe(sala.anfitriao)} pode começar outra partida.</p>`);
}

const TELAS = { espera, escolha: escolhaDaPergunta, escrita, conferencia, leitura, votacao, revelacao, placar, fim };

function menu() {
  const manda = comanda(sala.anfitriao);
  const fechar = () => { menuAberto = false; desenhar(); };
  return html`<div class="cortina" @click=${(e) => { if (e.target === e.currentTarget) fechar(); }}>
    <div class="painel" role="dialog" aria-modal="true" aria-label="Menu">
      <h2>Sala ${codigo}</h2>
      <ul class="pessoas-menu">${jogo.jogadores(sala).map((j) => html`<li class=${online(j.id) ? '' : 'ausente'}>
        <span>${j.nome}${j.id === sala.rodada?.chefe && emRodada() ? ' · chefe' : ''}${online(j.id) ? '' : ' · sem conexão'}</span>
        ${manda && j.id !== pid ? html`<button @click=${() => {
          if (confirm(`Tirar ${j.nome} da partida?`)) agir(jogo.remover, j.id);
        }}>Tirar</button>` : nothing}</li>`)}</ul>
      ${botao('Convidar mais gente', convidar)}
      ${emRodada() ? botao('Anular a rodada e passar o chefe', () => {
        if (!confirm('Anular esta rodada? Ninguém pontua e o próximo vira chefe.')) return;
        menuAberto = false;
        agir(jogo.anularRodada);
      }, { classe: 'vazado' }) : nothing}
      ${botao('Sair da sala', sair, { classe: 'vazado' })}
      ${botao('Fechar', fechar, { classe: 'vazado' })}
      ${comoJoga()}
    </div></div>`;
}

// ---------- desenho ----------

function desenhar() {
  let conteudo;
  if (!codigo) conteudo = inicio();
  else if (sala === undefined) conteudo = tela('aguardar', html`<p>${aviso ? '' : 'Procurando a sala…'}</p>`);
  else if (sala === null) conteudo = salaInexistente();
  else if (!pid || !sala.jogadores?.[pid]) conteudo = entrada();
  else conteudo = html`${TELAS[sala.fase](sala.rodada?.chefe === pid)}${menuAberto ? menu() : nothing}`;
  render(conteudo, raiz);

  const atual = `${codigo}:${sala?.fase}:${sala?.rodada?.numero}:${sala?.rodada?.passo}`;
  if (atual !== telaAnterior) {
    telaAnterior = atual;
    scrollTo(0, 0);
  }
}

function aoMudarSala(nova) {
  const eraDaSala = Boolean(pid && sala?.jogadores?.[pid]);
  const rodadaAntes = chaveDaRodada();
  sala = nova;
  if (eraDaSala && sala && !sala.jogadores?.[pid]) {
    aviso = 'Você saiu desta partida. Entre de novo se quiser continuar.';
    pid = null;
    menuAberto = false;
  }
  if (sala?.rodada && rascunho.chave !== chaveDaRodada()) {
    const salvo = guardado.ler('rascunho', null);
    rascunho = salvo?.chave === chaveDaRodada() ? salvo : { chave: chaveDaRodada(), texto: '' };
  }
  if (rodadaAntes !== chaveDaRodada() || sala?.fase !== 'votacao') votoTocado = null;
  if (sala?.fase !== 'escrita') editando = false;
  const vista = sala?.rodada?.pergunta?.id;
  if (vista) {
    const vistas = guardado.ler('vistas', []);
    if (!vistas.includes(vista)) guardado.gravar('vistas', [...vistas, vista]);
  }
  desenhar();
}

function abrirPeloEndereco() {
  const c = decodeURIComponent(location.hash.slice(1)).toUpperCase();
  pararDeOuvir?.();
  pararDeOuvir = null;
  codigo = banco.configurado && /^[A-Z]{4}$/.test(c) ? c : null;
  sala = undefined;
  aviso = '';
  menuAberto = false;
  homonimo = null;
  pid = codigo ? guardado.ler(`sala:${codigo}`, null) : null;
  if (codigo) {
    let primeira = true;
    pararDeOuvir = banco.acompanhar(codigo, (nova) => {
      if (primeira && pid && nova?.jogadores?.[pid]) banco.marcarPresenca(codigo, pid).catch(console.error);
      primeira = false;
      aoMudarSala(nova);
    }, (e) => {
      console.error(e);
      aviso = 'Não consegui abrir a sala. Recarregue a página.';
      desenhar();
    });
  }
  desenhar();
}

// A tela não apaga enquanto a pessoa espera a vez dela.
let telaAcesa = null;
async function manterTelaAcesa() {
  if (document.visibilityState !== 'visible' || !codigo || (telaAcesa && !telaAcesa.released)) return;
  try { telaAcesa = await navigator.wakeLock?.request('screen'); } catch { /* economia de bateria */ }
}

// Celular bloqueado ou em outro app perde a conexão sem perceber e ficaria
// parado na tela antiga. Ao voltar, abre uma conexão nova.
let escondidoDesde = null;
function aoMudarVisibilidade() {
  if (document.visibilityState !== 'visible') {
    escondidoDesde = Date.now();
    return;
  }
  if (codigo && escondidoDesde && Date.now() - escondidoDesde > 2000) banco.reconectar();
  escondidoDesde = null;
  manterTelaAcesa();
}

async function iniciar() {
  abrirPeloEndereco();
  addEventListener('hashchange', abrirPeloEndereco);
  document.addEventListener('visibilitychange', aoMudarVisibilidade);
  document.addEventListener('click', manterTelaAcesa);
  addEventListener('online', () => { if (codigo) banco.reconectar(); });
  if (banco.configurado) {
    banco.acompanharConexao((sim) => {
      jaConectou ||= sim;
      conectado = sim || !jaConectou; // não avisa enquanto a primeira conexão abre
      if (sim && codigo && pid && sala?.jogadores?.[pid]) banco.marcarPresenca(codigo, pid).catch(console.error);
      desenhar();
    });
  }
  const r = await fetch('perguntas.json', { cache: 'no-cache' });
  perguntas = await r.json();
}

iniciar();
