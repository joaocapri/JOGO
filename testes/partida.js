// Partida completa com vários celulares simulados, contra o emulador do Firebase
// e com as regras de segurança reais. Rode com: npm run test:partida
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { connect, createServer as createTcp } from 'node:net';
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';

const raiz = join(import.meta.dirname, '..');
const telas = join(import.meta.dirname, 'telas');
mkdirSync(telas, { recursive: true });
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const bancoUrl = 'http://127.0.0.1:9000';

const servidor = createServer((req, res) => {
  const caminho = normalize(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
  try {
    const corpo = caminho === '/js/config.js'
      ? `export const urlDoBanco = '${bancoUrl}/?ns=demo-blefopedia-default-rtdb';`
      : readFileSync(join(raiz, caminho));
    res.writeHead(200, { 'content-type': tipos[extname(caminho)] ?? 'text/plain' }).end(corpo);
  } catch { res.writeHead(404).end(); }
}).listen(0);
const site = `http://127.0.0.1:${servidor.address().port}/`;

const navegador = await chromium.launch();
const erros = [];
const celulares = {};

// Ponte até o banco que sabe "congelar": imita o iPhone que volta do bloqueio
// com uma conexão morta, que não recebe nada e não dá erro.
const pontes = [];
const ponte = createTcp((lado) => {
  const outro = connect(9000, '127.0.0.1');
  lado.pipe(outro).pipe(lado);
  for (const s of [lado, outro]) s.on('error', () => { lado.destroy(); outro.destroy(); });
  pontes.push([lado, outro]);
}).listen(0);
const congelar = () => pontes.forEach((par) => par.forEach((s) => { s.unpipe(); s.pause(); }));
const mudarVisibilidade = (p, estado) => p.evaluate((e) => {
  Object.defineProperty(document, 'visibilityState', { value: e, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}, estado);

async function celular(nome, endereco, { pelaPonte = false } = {}) {
  const contexto = await navegador.newContext({ viewport: { width: 390, height: 760 }, locale: 'pt-BR' });
  const p = await contexto.newPage();
  p.setDefaultTimeout(8000);
  if (pelaPonte) {
    await p.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript',
      body: `export const urlDoBanco = 'http://127.0.0.1:${ponte.address().port}/?ns=demo-blefopedia-default-rtdb';` }));
  }
  p.on('pageerror', (e) => erros.push(`${nome}: ${e}`));
  p.on('console', (m) => m.type() === 'error' && erros.push(`${nome}: ${m.text()}`));
  p.on('dialog', (d) => d.accept());
  await p.goto(endereco);
  await p.getByLabel('Seu nome').fill(nome);
  celulares[nome] = p;
  return p;
}
const tocar = (p, nome) => p.getByRole('button', { name: nome }).click();
const foto = async (p, nome) => {
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${nome} estoura a largura`);
  await p.screenshot({ path: join(telas, `${nome}.png`), animations: 'disabled' });
};

async function rodada(chefe, outros, n, fotos) {
  const c = celulares[chefe];
  await c.getByText('Escolha a pergunta').waitFor();
  assert.equal(await c.locator('.carta').count(), 3);
  if (fotos) await foto(c, '03-escolha');
  await c.locator('.carta').first().click();
  const todos = [...outros, chefe];
  for (const [i, nome] of todos.entries()) {
    const p = celulares[nome];
    await p.locator('textarea').fill(`blefe de ${nome} na rodada ${n}`);
    if (fotos && i === 0) await foto(p, '04-escrita');
  }
  // Todos enviam ao mesmo tempo, para exercitar as transações concorrentes.
  await Promise.all(outros.map((nome) => tocar(celulares[nome], 'Enviar')));
  // Os envios dos outros não apagam o que o chefe está escrevendo, e ele ainda não vê a verdade.
  await c.waitForTimeout(200);
  assert.equal(await c.locator('textarea').inputValue(), `blefe de ${chefe} na rodada ${n}`);
  assert.equal(await c.locator('.segredo').count(), 0);
  if (fotos) await foto(celulares[outros[0]], '04b-enviada');
  await tocar(c, 'Enviar');
  await c.getByText('Alguém acertou?').waitFor();
  if (fotos) await foto(c, '05-conferencia');
  await tocar(c, 'Ninguém acertou, continuar');
  await c.getByText('Leia em voz alta').waitFor();
  assert.equal(await c.locator('.ler li').count(), outros.length + 2);
  if (fotos) { await foto(c, '06-leitura'); await foto(celulares[outros[0]], '06b-escuta'); }
  const textos = await c.locator('.ler li span').allInnerTexts();
  if (n === 1) {
    // Clara bloqueia o celular, a conexão morre, a votação abre e ela volta.
    await mudarVisibilidade(celulares.Clara, 'hidden');
    congelar();
    await celulares.Clara.waitForTimeout(2200);
  }
  await tocar(c, 'Já li todas, abrir a votação');
  if (n === 1) {
    await celulares.Bruno.getByText('Qual número é a verdade?').waitFor();
    assert.equal(await celulares.Clara.getByText('Qual número é a verdade?').count(), 0);
    await mudarVisibilidade(celulares.Clara, 'visible');
    await celulares.Clara.getByText('Qual número é a verdade?').waitFor();
  }
  await Promise.all(outros.map(async (nome, i) => {
    const p = celulares[nome];
    // O primeiro cai no blefe do segundo; os outros caem no do primeiro.
    const alvo = textos.findIndex((t) => t.includes(`de ${outros[i === 0 ? 1 : 0]} na`));
    await p.locator('.volume').nth(alvo).click();
    const corpo = await p.locator('main').innerText();
    for (const t of textos) assert.ok(!corpo.includes(t), 'a votação não pode mostrar os textos');
    if (fotos && i === 0) await foto(p, '07-votacao');
    await tocar(p, /^Votar no número/);
  }));
  await tocar(c, 'Começar a revelação');
  await c.getByText('Inventada por').waitFor();
  if (fotos) {
    await celulares[outros[0]].getByText('Inventada por').waitFor();
    await foto(celulares[outros[0]], '08-blefe');
  }
  await tocar(c, 'Revelar a próxima');
  await tocar(c, 'Revelar a verdade');
  await c.locator('.revelado.verdade').waitFor();
  if (fotos) await foto(c, '09-verdade');
  await tocar(c, 'Ver o placar');
}

try {
  const ana = await celular('Ana', site);
  await foto(ana, '01-inicio');
  await tocar(ana, 'Criar sala');
  await ana.locator('.convite').waitFor();
  const link = ana.url();
  for (const nome of ['Bruno', 'Clara', 'Davi']) await celular(nome, link, { pelaPonte: nome === 'Clara' });
  for (const [i, n] of ['Bruno', 'Clara', 'Davi'].entries()) {
    await tocar(celulares[n], 'Entrar na sala');
    await ana.locator('.pessoas li').nth(i + 1).waitFor(); // a ordem de entrada é a ordem dos chefes
  }
  await tocar(ana, '15 pontos');
  await foto(ana, '02-espera');

  // Individual: cada rodada dá 3 ao chefe, 2 ao primeiro votado e 1 ao segundo.
  await tocar(ana, 'Começar a partida');
  const ordem = ['Ana', 'Bruno', 'Clara', 'Davi'];
  const pontos = Object.fromEntries(ordem.map((n) => [n, 0]));
  for (let n = 1; ; n++) {
    const chefe = ordem[(n - 1) % 4];
    const outros = ordem.filter((x) => x !== chefe);
    await rodada(chefe, outros, n, n === 1);
    pontos[chefe] += 3; pontos[outros[0]] += 2; pontos[outros[1]] += 1;
    const [a, b] = Object.values(pontos).sort((x, y) => y - x);
    await ana.locator('.placar').waitFor();
    for (const nome of ordem) {
      const linha = ana.locator('.placar li', { hasText: nome });
      assert.equal(await linha.locator('strong').innerText(), String(pontos[nome]), `pontos de ${nome} na rodada ${n}`);
    }
    if (n === 1) await foto(ana, '10-placar');
    if (n === 2) {
      // Recarregar mantém a pessoa; entrar de outro celular com o mesmo nome recupera o lugar.
      await ana.reload();
      await ana.locator('.placar').waitFor();
      await celulares.Davi.context().close();
      const davi = await celular('Davi', link);
      await davi.waitForTimeout(500);
      await tocar(davi, 'Entrar na sala');
      await tocar(davi, 'Sim, sou eu');
      await davi.locator('.placar').waitFor();
    }
    if (a >= 15 && a > b) break;
    await tocar(celulares[ordem[n % 4]], 'Começar a próxima rodada');
  }
  await ana.getByText('venceu').waitFor();
  await foto(ana, '11-fim');

  // Em equipes, com o chefe anulando a rodada pelo menu.
  await tocar(ana, 'Jogar de novo');
  await tocar(ana, '2 equipes');
  await ana.locator('.equipe').first().waitFor();
  await foto(ana, '12-equipes');
  await tocar(ana, 'Começar a partida');
  await ana.locator('.carta').first().click();
  for (const n of ['Ana', 'Bruno', 'Clara', 'Davi']) {
    await celulares[n].locator('textarea').fill(`equipe ${n}`);
    await tocar(celulares[n], 'Enviar');
  }
  await tocar(ana, /equipe Davi/i); // o chefe marca que Davi acertou
  await tocar(ana, '1 pessoa acertou, continuar');
  await tocar(ana, 'Já li todas, abrir a votação');
  await celulares.Davi.getByText('Você escreveu a verdade!').waitFor();
  await celulares.Clara.getByText('da equipe').waitFor();
  await tocar(ana, 'Menu');
  await foto(ana, '13-menu');
  await tocar(ana, 'Anular a rodada e passar o chefe');
  await celulares.Bruno.getByText('Agora o chefe é você.').waitFor();
  await foto(celulares.Bruno, '14-placar-equipes');

  // Duelo até o fim: Eva sempre descobre e sempre engana, então vence por 4 a 0 em cada rodada.
  const eva = await celular('Eva', site);
  await tocar(eva, 'Criar sala');
  await tocar(eva, 'Duelo, só para 2');
  await foto(eva, '15-duelo-espera');
  const igor = await celular('Igor', eva.url());
  await tocar(igor, 'Entrar na sala');
  await tocar(eva, /^6 pontos/);
  await tocar(eva, 'Começar a partida');
  const ler = async (leitor, eleitor, acerta) => {
    await leitor.getByText('Leia em voz alta para').waitFor();
    const lidos = await leitor.locator('.ler li span').allInnerTexts();
    assert.equal(lidos.length, 3);
    const alvo = lidos.findIndex((t) => t.startsWith('Mentira') !== acerta);
    await eleitor.locator('.volume').nth(alvo).click();
    const corpo = await eleitor.locator('main').innerText();
    for (const t of lidos) assert.ok(!corpo.includes(t), 'o duelo não pode mostrar os textos a quem vota');
    await foto(leitor, '17-duelo-leitura');
    await foto(eleitor, '18-duelo-voto');
    await tocar(eleitor, /^Votar no número/);
  };
  for (let n = 1; n <= 2; n++) {
    for (const p of [eva, igor]) {
      if (n === 1) await tocar(p, 'Trocar a pergunta');
      await p.getByLabel('Primeira mentira').fill('mentira um');
      await p.getByLabel('Segunda mentira').fill('mentira dois');
    }
    await foto(eva, '16-duelo-escrita');
    await Promise.all([tocar(eva, 'Enviar'), tocar(igor, 'Enviar')]);
    const [primeiro, segundo] = n === 1 ? [eva, igor] : [igor, eva];
    await ler(primeiro, segundo, segundo === eva);
    await primeiro.locator('.revelado.verdade').waitFor();
    await foto(primeiro, `19-duelo-revelacao-${n}`);
    await tocar(segundo, 'Agora eu leio');
    await ler(segundo, primeiro, primeiro === eva);
    await tocar(segundo, 'Ver o placar');
    if (n === 1) await tocar(igor, 'Começar a próxima rodada');
  }
  await igor.getByText('Eva venceu!').waitFor();
  assert.equal(await igor.locator('.placar li', { hasText: 'Eva' }).locator('strong').innerText(), '8');
  await foto(igor, '20-duelo-fim');

  // As regras barram leitura da lista de salas, apagar sala e campos estranhos.
  const codigo = link.split('#')[1];
  const pedir = (caminho, opcoes) => fetch(`${bancoUrl}/${caminho}.json?ns=demo-blefopedia-default-rtdb`, opcoes).then((r) => r.status);
  assert.equal(await pedir('salas'), 401);
  assert.equal(await pedir(`salas/${codigo}`, { method: 'DELETE' }), 401);
  assert.equal(await pedir(`salas/${codigo}/lixo`, { method: 'PUT', body: '"x"' }), 401);

  assert.deepEqual(erros, []);
  console.log('Partida completa sem erros.');
} catch (e) {
  for (const [n, p] of Object.entries(celulares)) await p.screenshot({ path: join(telas, `falha-${n}.png`) }).catch(() => {});
  console.error(e, erros);
  process.exitCode = 1;
} finally {
  await navegador.close();
  servidor.close();
  ponte.close();
  pontes.flat().forEach((s) => s.destroy());
}
