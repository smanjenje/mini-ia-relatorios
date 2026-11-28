# Mini IA Chatbot

Chatbot em Node.js com **zero dependências de IA** (Bag of Words + TF-IDF + similaridade de cosseno), interface web em tempo real (Express + Socket.IO) e persistência de conversas em NDJSON.

## Recursos

- **Normalização**: remove acentos, minúsculas, plural leve (stemming).
- **TF-IDF**: palavras raras pesam mais que comuns.
- **Cosseno** com **margem top-1 vs top-2** (reduz falsos positivos).
- **Correção de typos** (distância de Levenshtein).
- **Fallback útil**: sugere a intent mais próxima.
- **Memória por sessão** + **follow-up** de mensagens curtas.
- **Persistência NDJSON** (`conversations/<id>.ndjson`) e opção de **continuar** conversa.
- **Web/API**: REST + WebSocket (typing/streaming), rate limit, helmet, CORS, validação.

## Instalação

```bash
npm install
cp .env.example .env   # opcional
```

## Uso

```bash
npm start     # chat no terminal
npm run web   # interface web em http://localhost:3000
npm test      # testes de integração
```

## API

| Método | Rota | Descrição |
|--------|------|-----------|
| POST | `/api/chat` | `{ message, sessionId }` → `{ reply, intent, score, margem, origem, sugestao }` |
| GET  | `/api/intents` | lista intents |
| GET  | `/api/conversations` | lista conversas salvas |
| GET  | `/api/conversations/:id` | histórico (turnos) de uma conversa |
| POST | `/api/reset` | `{ sessionId }` limpa a memória da sessão |
| GET  | `/api/context` | retorna o contexto atual do bot |
| POST | `/api/context` | carrega/atualiza o contexto via JSON (persiste em `data/context.json`) |

WebSocket: evento `message` `{ message, sessionId }` → `typing` + `reply`.

## Contexto do bot (`data/context.json`)

O contexto reúne as informações que dão coerência às respostas:

- **`sistema`**: papel, objetivo, tom, limites e mensagem de transferência (usada como fallback).
- **`negocio.faq`**: base de conhecimento (perguntas/respostas) que o bot responde diretamente (intent `faq`).
- **`canal`**: canal de origem (web, whatsapp, app...).
- **`usuario`**: idioma e nome (personaliza a saudação).

Carregue em runtime sem reiniciar:

```bash
curl -X POST http://localhost:3000/api/context \
  -H "Content-Type: application/json" \
  -d '{"sistema":{"nome":"Suporte Frota"},"negocio":{"faq":[{"pergunta":"qual o prazo de entrega","resposta":"3 dias úteis"}]}}'
```

O contexto é persistido em `data/context.json` e recarregado no próximo boot.

## Gramática, conjugação e frases corretas

Consultada **antes** do classificador (intent `gramatica`):

- **`lib/conjugador.js`**: motor de conjugação inspirado na pasta `verbos/` (known-verbs, formed-verbs, tenses). Cobre presente, pretérito perfeito/imperfeito, futuro, condicional, subjuntivo presente + gerúndio/particípio. Inclui dezenas de irregulares (ser, estar, ir, ter, fazer, dizer, poder, querer, ver, vir, dar, saber, trazer, pôr, ler…).
- **`data/verbo_dados.json`**: milhares de exemplos reais e estruturas sintáticas usados para gerar frases corretas.
- **`data/gramatica.json`**: regras (o que é verbo, modo, voz passiva…) + tabela legada.

**Contexto de conversa**: o bot lembra o último verbo e tempo. Você pode continuar com:
- «agora no futuro»
- «com eu» / «com nós»
- «dê um exemplo»
- «gere uma frase com o verbo X»

Exemplos:
```
conjuga o verbo comer no passado
agora no futuro
com eu
dê um exemplo
gere uma frase com o verbo fazer
o que é verbo
```

A pasta `verbos/` original (quiz de conjugação) permanece como referência e fonte de regras.

## Mini LLM (JS puro, zero dependências)

`lib/mini-llm.js` é um **modelo de linguagem generativo** treinado a partir de todo o conhecimento do bot (intents, FAQ, gramática, contexto). Usa **n-gramas de caracteres** (ordem configurável, padrão 3) e amostragem para gerar texto novo — sem nenhuma dependência externa.

```bash
npm run llm            # demo: treina e gera amostras
node bin/llm.js "status"   # gera a partir de uma semente
```

No servidor:
- `POST /api/gerar` `{ prompt, max }` → `{ text }`.
- No chat, mensagens que começam com **gere / crie / invente / escreva / improvise** ativam o LLM (origem `llm`).

Persistência do modelo: `MiniLLM.salvar(caminho)` / `MiniLLM.carregar(caminho)` (JSON).

> É um "mini LLM" estatístico (n-gramas), não um Transformer. Gera texto coerente em domínio pequeno; para texto aberto de alta qualidade seria necessário um modelo maior (via API/Ollama).

## Transformer (JS puro, zero dependências)

`lib/transformer.js` é um **Transformer decoder-only** implementado do zero: embeddings + positional, **atenção causal multi-head**, LayerNorm, FFN, **backprop manual** (validado por teste de gradiente) e geração por amostragem com `temperature`.

- Usado no servidor para gerar texto (mais contexto que o n-grama). Treino **sob demanda** (~1.7 s no corpus atual).
- Rotas: `POST /api/gerar` `{ prompt, max }` → `{ text, engine }`; gatilho `gere/crie/...` no chat.
- Ajustes (em `bin/server.js`, `obterTransformer`): `d`, `h`, `dff`, `layers`, `block`, `steps`, `lr`.
- Persistência: `MiniTransformer.toJSON()` / `MiniTransformer.fromJSON()`.

> Fluência limitada por corpus pequeno (~2 KB) e poucos passos. Para melhorar: aumente `steps`, `d`/`layers` e, principalmente, o volume de dados (intents/FAQ/gramática). É um Transformer real e correto, mas em escala de brinquedo.

### Treino em Worker (não bloqueante)

O treino do Transformer roda em um **Worker** (`worker_threads`, equivalente a Web Worker no Node), sem travar o event loop:

- `lib/train-worker.js` treina e envia **progresso** (`progress`/`done`) pela `parentPort`.
- No boot, `bot.iniciarTreino(io)` dispara o worker e emite `treino` via Socket.IO (a UI mostra "🧠 treinando X%" → "LLM pronto").
- Enquanto treina, o chat usa o n-grama como **fallback**; ao concluir, passa a usar o Transformer.
- Config: `TREINO_STEPS`, `TREINO_LR` (ou `config.treinoSteps/treinoLr`).
- Status: `GET /api/status` → `{ transformerPronto, treinoProgresso, intents }`.

### Aprendizado contínuo e auto-aprimoramento

O bot aprende com as interações e melhora sozinho:

- Toda troca de mensagem é registrada (`data/<DATA_DIR>/interacoes.ndjson`).
- `POST /api/feedback` `{ sessionId, nota (1-5) }`: avalia a última resposta da sessão.
- `GET /api/aprendizagem`: lista desconhecidos repetidos (candidatos a nova intent) e estatísticas.
- `POST /api/aprendizagem/promover` `{ pergunta, resposta, intento }`: promove um desconhecido a uma nova intent/FAQ (atualiza `data/intents.json` e o bot em tempo real).
- `POST /api/aprendizagem/ajustar-limite`: auto-ajusta o `limiteConfianca` com base na média de feedback (sobe se as notas forem altas, desce se baixas).
- Memória por sessão (`sessionId`) mantém o contexto da conversa (último intent/tópico) para follow-ups.

Exemplo de fluxo:
```
1. Usuário: "qual o endereço"   → não entendido (candidato)
2. Usuário repete 3×            → vira candidato com contagem 3
3. Feedback: nota 1             → registra insatisfação
4. Promover: "qual o endereço" → "Rua das Flores, 123" (intento "endereco")
5. Usuário: "qual o endereço"   → agora responde "Rua das Flores, 123" (intent endereco)
```

## Estrutura

```
bin/cli.js          # chat no terminal
bin/server.js       # servidor Express + Socket.IO
config/index.js     # config central (.env)
data/intents.json   # base de intents
lib/mini-ia.js      # motor (tokenização, TF-IDF, cosseno, sessões)
lib/store.js        # persistência NDJSON
public/index.html   # interface web
test/               # testes (node:test + supertest)
```

## Docker

```bash
docker build -t mini-ia .
docker run -p 3000:3000 mini-ia
```

## Configuração

Veja `.env.example` para porta, limiar, margem, memória, rate limit e CORS.