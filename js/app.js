import { html, render, nothing, qrcode } from '../vendor/libs.js';
import * as jogo from './jogo.js';
import * as banco from './banco.js';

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
  try {
    await fn();
  } catch (e) {
    console.error(e);
    aviso = 'Não deu para enviar. Confira a internet e tente de novo.';
  }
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
    else aviso = 'O chefe já fechou as respostas.';
  });
}

// ---------- peças ----------

const topo = () => html`
  <header class="topo">
    <span class="codigo">Sala ${codigo}</span>
    ${sala.rodada?.numero ? html`<span>Rodada ${sala.rodada.numero}</span>` : nothing}
    <button class="menu" @click=${() => { menuAberto = true; desenhar(); }}>Menu</button>
  </header>`;

const tela = (classe, corpo, acao = nothing) => html`
  <div class="tela ${classe}">
    ${pid && sala ? topo() : nothing}
    ${conectado ? nothing : html`<p class="faixa" role="status">Sem conexão. Tentando voltar…</p>`}
    <main>${corpo}</main>
    ${aviso || acao !== nothing ? html`<footer>
      ${aviso ? html`<p class="aviso" role="alert">${aviso}</p>` : nothing}${acao}</footer>` : nothing}
  </div>`;

const botao = (texto, acao, { classe = '', desligado = false } = {}) => html`
  <button class="botao ${classe}" ?disabled=${desligado || ocupado} @click=${acao}>${texto}</button>`;

const verbete = (p) => html`
  <section class="verbete"><p class="categoria">A pergunta</p><h1>${p.pergunta}</h1></section>`;

const quemFalta = (lista, feitos, rotulo) => {
  const faltam = lista.filter((j) => feitos[j.id] === undefined);
  return html`<section class="faltam">
    <p><strong>${lista.length - faltam.length} de ${lista.length}</strong> ${rotulo}</p>
    ${faltam.length ? html`<p class="suave">Falta ${nomes(faltam.map((j) => j.id))}</p>` : nothing}
  </section>`;
};

const marcaEquipe = (e) => html`<i class="cor cor${e}" aria-hidden="true"></i>`;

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
      <label class="campo">Código da sala
        <input name="codigo" maxlength="4" autocapitalize="characters" autocomplete="off" spellcheck="false"
          .value=${codigoDigitado} @input=${(e) => { codigoDigitado = e.target.value; }}></label>
      <button class="botao vazado">Entrar</button>
    </form>` : html`
    <p class="aviso">Falta ligar o banco de dados que sincroniza os celulares. O passo a passo está no README do projeto.</p>`}`);

const salaInexistente = () => tela('inicio', html`${lombadas}
  <p class="lema">Não existe nenhuma sala ${codigo}. Confira o código com quem criou.</p>
  ${botao('Voltar ao início', () => { location.hash = ''; })}`);

const entrada = () => tela('inicio', html`${lombadas}
  <h1>Sala ${codigo}</h1>
  <p class="lema">${jogo.jogadores(sala).length ? `Na sala: ${nomes(jogo.jogadores(sala).map((j) => j.id))}.` : 'A sala está vazia.'}</p>
  ${homonimo ? html`
    <p>${homonimo.nome} já está nesta partida, mas sem conexão. É você voltando?</p>
    ${botao('Sim, sou eu', () => tentar(() => assumir(homonimo.id)))}
    ${botao('Não, vou usar outro nome', () => { homonimo = null; desenhar(); }, { classe: 'vazado' })}` : html`
    <form @submit=${entrarNaSala}>${campoNome()}<button class="botao" ?disabled=${ocupado}>Entrar na sala</button></form>`}`);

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
  const pessoa = (j) => html`<li class=${online(j.id) ? '' : 'ausente'}>${j.nome}${j.id === pid ? ' (você)' : ''}</li>`;
  return tela('espera', html`
    <section class="convite">
      <img src=${codigoQr()} alt="QR code para entrar na sala" width="132" height="132">
      <div><p>Código da sala</p><strong>${codigo}</strong>
        ${botao('Convidar', convidar, { classe: 'vazado pequeno' })}</div>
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
    <section><h2>Pontuação</h2>
      <div class="pilulas">${escolha('Individual', 0, equipes, { equipes: 0 })}
        ${[2, 3, 4].map((n) => escolha(`${n} equipes`, n, equipes, { equipes: n }))}</div>
      <p class="rotulo">Ganha quem chegar a</p>
      <div class="pilulas">${jogo.METAS.map((n) => escolha(`${n} pontos`, n, meta, { meta: n }))}</div>
    </section>`,
  manda
    ? html`${falta ? html`<p class="suave">${falta}</p>` : nothing}
        ${botao('Começar a partida', () => agir(jogo.comecar, perguntas), { desligado: Boolean(falta) })}`
    : html`<p class="suave">${falta ?? `${nomeDe(sala.anfitriao)} começa a partida quando todos entrarem.`}</p>`);
}

// ---------- telas da rodada ----------

function escolhaDaPergunta(chefe) {
  if (!chefe) {
    return tela('aguardar', html`<h1>${nomeDe(sala.rodada.chefe)} é o chefe da rodada</h1>
      <p>Está escolhendo a pergunta. Prepare a cara de pau.</p>`);
  }
  return tela('chefe', html`<h1>Você é o chefe</h1>
    <p>Escolha a pergunta que vai render os melhores blefes. Só você vê as respostas.</p>
    ${sala.rodada.opcoes.map((o) => html`
      <button class="carta" ?disabled=${ocupado} @click=${() => agir(jogo.escolher, o.id)}>
        <span class="pergunta">${o.pergunta}</span><span class="resposta">${o.resposta}</span></button>`)}`,
  botao('Sortear outras três', () => agir(jogo.sortearOutras, perguntas), { classe: 'vazado' }));
}

function escrita(chefe) {
  const p = sala.rodada.pergunta;
  const quem = jogo.escritores(sala);
  const feitas = jogo.respostas(sala);
  if (chefe) {
    const alguma = Object.keys(feitas).length > 0;
    return tela('chefe', html`<p class="ordem">Leia a pergunta em voz alta</p>${verbete(p)}
      <p class="segredo">Verdade, só para você: <strong>${p.resposta}</strong></p>
      ${quemFalta(quem, feitas, 'já responderam')}`,
    alguma ? botao('Fechar sem esperar os outros', () => {
      if (confirm('Fechar agora? Quem não enviou fica sem blefe nesta rodada.')) agir(jogo.fecharEscrita);
    }, { classe: 'vazado' }) : nothing);
  }
  const minha = feitas[pid];
  if (minha && !editando) {
    return tela('jogador', html`${verbete(p)}
      <section class="enviada"><p class="rotulo">Você respondeu</p><p class="texto">${minha.texto}</p></section>
      ${quemFalta(quem, feitas, 'já responderam')}`,
    botao('Mudar minha resposta', () => { rascunho.texto = minha.texto; editando = true; desenhar(); }, { classe: 'vazado' }));
  }
  return tela('jogador', html`${verbete(p)}
    <form id="responder" @submit=${enviarResposta}>
      <label class="campo">Seu blefe, ou a verdade se você souber
        <textarea rows="3" maxlength=${jogo.MAX_RESPOSTA} .value=${rascunho.texto}
          @input=${(e) => { rascunho.texto = e.target.value; guardado.gravar('rascunho', rascunho); }}></textarea></label>
      <button class="botao" ?disabled=${ocupado}>Enviar resposta</button>
    </form>`);
}

function conferencia(chefe) {
  const p = sala.rodada.pergunta;
  if (!chefe) {
    return tela('aguardar', html`<h1>Respostas fechadas</h1>
      <p>${nomeDe(sala.rodada.chefe)} está conferindo e já vai ler tudo em voz alta.</p>`);
  }
  return tela('chefe', html`<h1>Alguém acertou?</h1>
    <p>Marque quem escreveu a verdade com outras palavras. A pessoa ganha ${jogo.PONTOS.escreveu} pontos e não vota.</p>
    <p class="segredo">A verdade: <strong>${p.resposta}</strong></p>
    <ul class="conferir">${Object.entries(jogo.respostas(sala)).map(([id, r]) => html`<li>
      <label><input type="checkbox" .checked=${r.certa} ?disabled=${ocupado}
        @change=${(e) => agir(jogo.marcarCerta, id, e.target.checked)}>
        <span>${r.texto}</span></label></li>`)}</ul>`,
  botao('Ir para a leitura', () => agir(jogo.montarLeitura)));
}

function leitura(chefe) {
  if (!chefe) {
    return tela('aguardar', html`<h1>Ouça com atenção</h1>
      <p>${nomeDe(sala.rodada.chefe)} vai ler todas as respostas. Uma delas é verdadeira.</p>
      <p class="citacao">${sala.rodada.pergunta.pergunta}</p>`);
  }
  return tela('chefe', html`<p class="ordem">Leia tudo em voz alta, sem rir</p>
    <p class="citacao">${sala.rodada.pergunta.pergunta}</p>
    <ol class="ler">${sala.rodada.lista.map((o, i) => html`<li><b>${i + 1}</b><span>${o.texto}</span></li>`)}</ol>`,
  botao('Já li, abrir votação', () => agir(jogo.abrirVotacao)));
}

function votacao(chefe) {
  const eleitores = jogo.eleitores(sala);
  const votos = jogo.votos(sala);
  const voto = votos[pid];
  const vota = eleitores.some((j) => j.id === pid);
  if (chefe || !vota || voto !== undefined) {
    const titulo = chefe ? 'Votação aberta' : vota ? 'Voto registrado' : 'Nesta você não vota';
    return tela(chefe ? 'chefe' : 'jogador', html`<h1>${titulo}</h1>
      ${!chefe && jogo.respostas(sala)[pid]?.certa ? html`<p>Você escreveu a verdade. Guarde segredo!</p>` : nothing}
      ${voto !== undefined ? html`<section class="enviada"><p class="rotulo">Você votou na ${voto + 1}</p>
        <p class="texto">${sala.rodada.lista[voto].texto}</p></section>` : nothing}
      ${quemFalta(eleitores, votos, 'já votaram')}
      ${chefe ? html`<ol class="ler menor">${sala.rodada.lista.map((o, i) => html`<li><b>${i + 1}</b><span>${o.texto}</span></li>`)}</ol>` : nothing}`,
    chefe && Object.keys(votos).length ? botao('Encerrar sem esperar os outros', () => {
      if (confirm('Encerrar a votação agora?')) agir(jogo.fecharVotacao);
    }, { classe: 'vazado' }) : nothing);
  }
  return tela('jogador', html`<p class="citacao">${sala.rodada.pergunta.pergunta}</p>
    <h1>Qual é a verdade?</h1>
    <div class="opcoes" role="group" aria-label="Respostas">${sala.rodada.lista.map((o, i) => {
      const minha = o.autores?.[pid];
      const presa = jogo.opcaoBloqueada(sala, pid, o);
      return html`<button class="opcao" aria-pressed=${votoTocado === i} ?disabled=${presa || ocupado}
        @click=${() => { votoTocado = i; desenhar(); }}><b>${i + 1}</b>
        <span>${o.texto}${presa ? html`<small>${minha ? 'Seu blefe' : 'Blefe da sua equipe'}</small>` : nothing}</span></button>`;
    })}</div>`,
  botao(votoTocado === null ? 'Escolha uma resposta' : `Votar na ${votoTocado + 1}`,
    () => agir(jogo.votar, pid, votoTocado), { desligado: votoTocado === null }));
}

function revelacao(chefe) {
  const { passo, pergunta, ganhos = {} } = sala.rodada;
  const { votados, ignorados, verdade } = jogo.passosDaRevelacao(sala);
  const total = votados.length + 1;
  const manda = comanda(sala.rodada.chefe);
  const comando = (texto) => (manda ? botao(texto, () => agir(jogo.avancarRevelacao, passo))
    : html`<p class="suave">${nomeDe(sala.rodada.chefe)} está revelando.</p>`);
  const classe = chefe ? 'chefe' : 'jogador';

  if (passo === 0) {
    return tela(classe, html`<h1>Votos fechados</h1><p class="citacao">${pergunta.pergunta}</p>
      <p>Hora de descobrir quem caiu no blefe de quem.</p>`, comando('Começar a revelação'));
  }
  if (passo < total) {
    const o = votados[passo - 1];
    return tela(classe, html`<section class="revelado blefe" data-passo=${passo}>
        <p class="carimbo">Blefe</p><p class="texto">${o.indice + 1}. ${o.texto}</p>
        <p class="autor">Invenção de <strong>${nomes(o.autores)}</strong></p>
        <p>Enganou ${nomes(o.votantes)}</p></section>`,
    comando(passo + 1 === total ? 'Revelar a verdade' : 'Revelar a próxima'));
  }
  const escreveram = Object.keys(jogo.respostas(sala)).filter((id) => jogo.respostas(sala)[id].certa);
  return tela(classe, html`<section class="revelado verdade">
      <p class="carimbo">Verdade</p><p class="citacao">${pergunta.pergunta}</p>
      <p class="texto">${verdade.texto}</p>${pergunta.curiosidade ? html`<p>${pergunta.curiosidade}</p>` : nothing}</section>
    <section class="resumo">
      ${verdade.votantes.length ? html`<p><strong>Acertou no voto:</strong> ${nomes(verdade.votantes)}</p>`
        : html`<p><strong>Ninguém votou na verdade.</strong>${ganhos[sala.rodada.chefe]?.chefe
            ? ` ${nomeDe(sala.rodada.chefe)} ganha ${jogo.PONTOS.chefe} pontos como chefe.` : ''}</p>`}
      ${escreveram.length ? html`<p><strong>Já sabia:</strong> ${nomes(escreveram)}</p>` : nothing}
      ${ignorados.length ? html`<h2>Não enganaram ninguém</h2><ul>${ignorados.map((o) =>
        html`<li>${o.texto} <small>${nomes(o.autores)}</small></li>`)}</ul>` : nothing}
    </section>`, comando('Ver o placar'));
}

const MOTIVOS = [
  ['verdade', () => 'votou na verdade'],
  ['votos', (n) => `enganou ${n}`],
  ['escreveu', () => 'escreveu a verdade'],
  ['chefe', () => 'ninguém acertou'],
];

function tabela() {
  const { meta } = sala.config;
  const porque = (id) => MOTIVOS.filter(([m]) => sala.rodada.ganhos?.[id]?.[m])
    .map(([m, texto]) => texto(sala.rodada.ganhos[id][m])).join(', ');
  return html`<ol class="placar">${jogo.classificacao(sala).map((l) => html`
    <li class=${l.id === pid ? 'eu' : ''}>
      <div class="nome">${l.equipe !== undefined && jogo.emEquipes(sala) ? marcaEquipe(l.equipe) : nothing}<span>${l.nome}</span>
        ${l.ganho ? html`<em>+${l.ganho}</em>` : nothing}<strong>${l.pontos}</strong></div>
      <div class="barra"><i style="width:${Math.min(100, (l.pontos / meta) * 100)}%"></i></div>
      ${l.membros
        ? html`<small>${l.membros.map((j) => `${j.nome} ${jogo.totalGanho(sala, j.id) ? `+${jogo.totalGanho(sala, j.id)}` : '0'}`).join(' · ')}</small>`
        : porque(l.id) ? html`<small>${porque(l.id)}</small>` : nothing}
    </li>`)}</ol>`;
}

function placar() {
  const proximo = jogo.proximoChefe(sala);
  const eu = proximo.id === pid;
  const pode = jogo.jogadores(sala).length >= 3;
  return tela('jogador', html`<h1>Placar</h1><p>Ganha quem chegar a ${sala.config.meta} pontos.</p>
    ${jogo.empateNaMeta(sala) ? html`<p class="ordem">Empate no topo! Mais uma rodada para decidir.</p>` : nothing}
    ${tabela()}`,
  !pode ? html`<p class="suave">Precisa de pelo menos 3 pessoas para continuar.</p>`
    : comanda(proximo.id)
      ? html`<p class="suave">${eu ? 'Você é o próximo chefe.' : `${proximo.nome} é o próximo chefe, mas está sem conexão.`}</p>
          ${botao('Próxima rodada', () => agir(jogo.proximaRodada, perguntas))}`
      : html`<p class="suave">${proximo.nome} é o próximo chefe e começa a rodada.</p>`);
}

function fim() {
  const v = jogo.classificacao(sala)[0];
  return tela('chefe fim', html`<p class="ordem">Fim de jogo</p>
    <h1>${v.nome} venceu</h1>
    <p>${v.membros ? `${nomes(v.membros.map((j) => j.id))}: mentira em equipe.` : 'A maior autoridade em coisas que não existem.'}</p>
    ${tabela()}`,
  comanda(sala.anfitriao) ? botao('Jogar de novo', () => agir(jogo.voltarParaEspera))
    : html`<p class="suave">${nomeDe(sala.anfitriao)} pode começar outra partida.</p>`);
}

const TELAS = { espera, escolha: escolhaDaPergunta, escrita, conferencia, leitura, votacao, revelacao, placar, fim };

function menu() {
  const manda = comanda(sala.anfitriao);
  const emRodada = !['espera', 'placar', 'fim'].includes(sala.fase);
  const fechar = () => { menuAberto = false; desenhar(); };
  return html`<div class="cortina" @click=${(e) => { if (e.target === e.currentTarget) fechar(); }}>
    <div class="painel" role="dialog" aria-modal="true" aria-label="Menu">
      <h2>Sala ${codigo}</h2>
      <ul class="pessoas-menu">${jogo.jogadores(sala).map((j) => html`<li class=${online(j.id) ? '' : 'ausente'}>
        <span>${j.nome}${j.id === sala.rodada?.chefe && emRodada ? ' · chefe' : ''}${online(j.id) ? '' : ' · sem conexão'}</span>
        ${manda && j.id !== pid ? html`<button @click=${() => {
          if (confirm(`Tirar ${j.nome} da partida?`)) agir(jogo.remover, j.id);
        }}>Tirar</button>` : nothing}</li>`)}</ul>
      ${botao('Convidar mais gente', convidar)}
      ${emRodada ? botao('Anular a rodada e passar o chefe', () => {
        if (!confirm('Anular esta rodada? Ninguém pontua e o próximo vira chefe.')) return;
        menuAberto = false;
        agir(jogo.anularRodada);
      }, { classe: 'vazado' }) : nothing}
      ${botao('Sair da sala', sair, { classe: 'vazado' })}
      ${botao('Fechar', fechar, { classe: 'vazado' })}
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
async function manterTelaAcesa() {
  if (document.visibilityState !== 'visible' || !codigo) return;
  try { await navigator.wakeLock?.request('screen'); } catch { /* economia de bateria */ }
}

async function iniciar() {
  abrirPeloEndereco();
  addEventListener('hashchange', abrirPeloEndereco);
  document.addEventListener('visibilitychange', manterTelaAcesa);
  document.addEventListener('click', manterTelaAcesa, { once: true });
  if (banco.configurado) {
    banco.acompanharConexao((sim) => {
      jaConectou ||= sim;
      conectado = sim || !jaConectou; // não avisa enquanto a primeira conexão abre
      if (sim && codigo && pid && sala?.jogadores?.[pid]) banco.marcarPresenca(codigo, pid).catch(console.error);
      desenhar();
    });
  }
  const r = await fetch('perguntas.json');
  perguntas = await r.json();
}

iniciar();
