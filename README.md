# Blefopédia

Jogo de blefe para jogar com os amigos, cada um no seu celular, inspirado no Jogo da Enciclopédia. O chefe da rodada escolhe uma pergunta estranha e todos inventam uma resposta, inclusive ele. Depois o chefe vê a verdade, marca quem acertou e lê tudo em voz alta, com um número para cada resposta. Os outros votam no número que acham verdadeiro. O texto só aparece nos celulares na revelação, para o jeito de escrever não entregar a verdade.

## Pontos

| Situação | Pontos |
| --- | --- |
| Cada voto que o seu blefe recebe | 1 |
| Votar na verdade | 2 |
| Escrever a verdade (a pessoa não vota nessa rodada) | 3 |
| Chefe, se ninguém votar na verdade | 3 |

Ganha quem chegar à meta sozinho na frente. Com empate no topo, joga-se mais uma rodada. Em equipes, os pontos dos membros somam e ninguém vota no blefe do colega. São pelo menos 3 pessoas, ou 2 por equipe. Para 2 pessoas, há o Duelo.

## Duelo, para 2 pessoas

Cada um recebe uma pergunta diferente, já com a verdade, e inventa duas mentiras. Um lê a pergunta e as três respostas numeradas, e o outro vota no número. Depois invertem. Descobrir a verdade vale 2 pontos; se o outro cair na mentira, os 2 pontos são de quem inventou.

## Colocar no ar

### 1. Banco de dados (Firebase, plano gratuito)

O Firebase sincroniza os celulares. O plano Spark não pede cartão.

1. Entre em [console.firebase.google.com](https://console.firebase.google.com) com uma conta Google e crie um projeto. O Google Analytics pode ficar desligado.
2. No menu, abra **Databases & Storage > Realtime Database** e toque em **Create database**. Aceite o local sugerido e escolha **Locked mode**.
3. Na aba **Rules**, apague o que estiver lá, cole o conteúdo de [`database.rules.json`](database.rules.json) e toque em **Publish**.
4. Na aba **Data**, copie o endereço que começa com `https://` e coloque em [`js/config.js`](js/config.js). Esse endereço não é uma senha: ele fica visível no site de qualquer forma.

### 2. Site (GitHub Pages)

Em **Settings > Pages**, escolha **Deploy from a branch**, a branch principal e a pasta **/ (root)**. Não há etapa de build.

## Perguntas

Ficam em [`perguntas.json`](perguntas.json), uma lista de objetos com `id`, `categoria`, `pergunta`, `resposta`, `curiosidade` e `fonte`. O `id` usa letras minúsculas, números e hífen e não deve mudar, porque é ele que evita repetição.

## O que as regras do banco protegem

As regras impedem listar as salas, apagar uma sala e gravar textos enormes ou campos desconhecidos. Não há login: quem tem o código de uma sala pode mexer nela, e quem abrir as ferramentas do navegador consegue ver a resposta certa. Para um jogo entre amigos, essa foi a troca por não exigir conta de ninguém.

## Desenvolvimento

- `js/jogo.js`: regras do jogo, sem tela nem rede
- `js/banco.js`: sincronização
- `js/app.js`: telas
- `?v=N` em `index.html` e nos `import` de `js/`: aumente o número em todos ao publicar, para os celulares não misturarem arquivos antigos e novos
- `js/bichos.js`: personagens dos jogadores
- `js/efeitos.js`: sons, vibração e confete
- `vendor/libs.js`: Firebase, lit-html e gerador de QR code empacotados (`npm run vendor`)

```sh
npm install
npm test               # regras do jogo
npm run test:partida   # partida completa com quatro celulares simulados (precisa de Java)
```
