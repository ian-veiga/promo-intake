# Promo Intake

Aplicação web que recebe a planilha semanal de promoções (CSV). Ela classifica cada linha como **cadastrada**, **em revisão** ou **rejeitada**, sempre com o motivo. As linhas cadastradas são gravadas numa tabela que faz o papel do ERP, uma pessoa aprova ou rejeita as duvidosas, e um dashboard mostra os resultados com todos os números vindos de consultas SQL.

- **Aplicação no ar:** https://promo-intake-six.vercel.app (pública, sem login)
- **Plano da solução (1 página, para quem decide):** [docs/plano-da-solucao.md](docs/plano-da-solucao.md)
- **Especificação e decisões:** [SPEC.md](SPEC.md) · **Log de IA:** [docs/ai-log.md](docs/ai-log.md)

## Como funciona

```
Navegador ── POST /svc/api/process (CSV + data de recebimento) ──► FastAPI
   reader     codificação (utf-8-sig → cp1252), separador (; , tab), nomes de coluna alternativos, toda célula lida como texto
   normalize  só formato: " 1010 " → 1010, f04 → F04, "R$ 12,84" → 12.84, 13/12/2026 → 2026-12-13
   validate   função pura: 23 códigos de motivo, status = rejeitada > revisão > cadastrada
   ingest     uma função do Postgres (ingest_upload) = uma única transação
Navegador ── listas + dashboard ◄── Next.js no servidor (PostgREST, chave secreta, só no servidor)
Navegador ── POST /svc/api/enrich/{id} ──► explicações da IA, conferidas pelo código, gravadas via save_ai_notes()
```

- **Rejeitada** = cadastrar é impossível ou não faz sentido (produto ou filial inexistente, filial encerrada, preço ou data faltando ou ilegível, datas invertidas, promoção já encerrada, linha duplicada). **Em revisão** = dá para cadastrar, mas há risco (abaixo do custo, desconto acima de 50%, preço não menor que o atual, conflitos, duração longa, código recuperado pela descrição, descrição divergente, valor lido pela IA). Quando as duas coisas se aplicam, a rejeição vence, e todos os motivos ficam guardados.
- O arquivo fornecido (recebido em 30/11/2026) dá **150 = 76 cadastradas + 35 em revisão + 39 rejeitadas**. O teste `backend/tests/test_validate.py` confere isso com os IDs exatos de cada linha.
- **O banco também recusa dado errado:** chaves estrangeiras, checagens, uma regra de exclusão (`btree_gist`) que impede promoções sobrepostas para o mesmo produto e filial, e um gatilho que recusa filial encerrada. É a segunda linha de defesa, atrás das regras em Python.
- **O mesmo arquivo enviado duas vezes** (identificado pelo SHA-256 dos bytes) é recusado antes do processamento. Arquivos novos são comparados com o que já está cadastrado ou pendente de revisão.
- **"Vigente / agendada / encerrada"** é calculado pelas datas no fuso `America/Recife` (view `v_promotion_stages`). Esse estado nunca é gravado.

## Ferramentas usadas em cada etapa

| Etapa | Ferramenta |
|---|---|
| Planejamento, especificação, código, testes, documentação | Claude Code (Claude Opus 5.5), guiado pelo `CLAUDE.md` e pelo `SPEC.md`; cada mudança revisada e commitada em passos pequenos |
| Interface | Next.js 16 (App Router, TypeScript, Tailwind) |
| Validação e API | Python 3.12 + FastAPI, módulo `csv` (sem pandas) |
| Banco de dados | Supabase (Postgres), com estrutura e funções em migrations SQL |
| Hospedagem | Vercel (um projeto, Vercel Services: Next.js + FastAPI) |
| IA dentro da aplicação | OpenAI Responses API, modelo `gpt-6-luna`, limite de gasto de US$ 3/mês |
| Repositório | GitHub |

## Erros encontrados na base e a decisão para cada tipo

Recebida em 30/11/2026. 150 linhas = 76 cadastradas + 35 em revisão + 39 rejeitadas.

| O que foi encontrado | Linhas | Decisão | Por quê |
|---|---|---|---|
| Filial em minúscula (`f04`), espaços no código, vírgula decimal, prefixo `R$`, datas `DD/MM/AAAA`, BOM no UTF-8 | várias | **Corrigido automaticamente**, com uma nota na linha | É só formato; o valor não é ambíguo |
| Código de produto fora do cadastro ("Combo Verao", "Produto Teste"…) | 8 | Rejeitar | Não há o que cadastrar |
| Filial em branco ou inexistente (`F99`, `FXX`, `F10`, `F0A`) | 6 | Rejeitar | `F0A` nunca é "corrigida" para `F04`: seria um palpite |
| Filial encerrada (F07, F08) | 3 | Rejeitar | Loja fechada não faz promoção |
| Preço em branco / data em branco | 3 / 3 | Rejeitar | Falta informação |
| Data de fim antes da de início | 6 | Rejeitar (pede reenvio) | Trocar as datas seria um palpite |
| Promoção já encerrada antes de 30/11 | 5 | Rejeitar | Não faz sentido cadastrar |
| Cópia exata de uma linha anterior | 5 | Rejeitar a cópia | A primeira é avaliada normalmente |
| Mesmo produto e filial, datas sobrepostas, condições diferentes | 6 pares | **Revisão** (as duas linhas) | Só uma pessoa pode escolher qual preço vale |
| Preço abaixo do custo | 13 | Revisão | Possível (promoção para atrair cliente), mas arriscado; 6 delas têm descontos de 78–90%, provavelmente erro de digitação |
| Preço promocional não menor que o atual | 7 | Revisão | Não é de fato uma promoção |
| Descrição não bate com o código | 4 | Revisão + sugestão da IA | O que está certo, o código ou a descrição? |
| Código em branco, descrição igual a um produto do cadastro | 1 | Revisão com código sugerido | Dá para recuperar, mas precisa confirmar |
| Promoção de ~5 meses | 3 | Revisão | Duração fora do comum |

Cinco linhas têm dois problemas (por exemplo, datas invertidas **e** abaixo do custo). A rejeição vence e os dois motivos ficam guardados.

## Onde usei IA, onde usei regra fixa, e por quê

| Tarefa | Quem faz | Por quê |
|---|---|---|
| Correção de formatos, todas as regras de validação, o status, todos os números do dashboard, as frases de insight | **Regras fixas / SQL** | Mesmo arquivo → mesmo resultado; dá para testar; todo número pode ser rastreado até uma função SQL (veja "Como conferir um número do dashboard") |
| Explicar uma exceção em português simples, com uma ação sugerida | IA | Redigir é tarefa de escrita. **Todo número citado no texto precisa existir nos dados daquela linha**, senão o texto é descartado |
| Propor o mapeamento de colunas de uma planilha em formato desconhecido | IA + **o usuário confirma** | Conferido pelo código (campos conhecidos, cada um usado uma vez, obrigatórios presentes, conteúdo plausível); nada é gravado antes do clique |
| Ler um valor que nenhuma regra consegue ler ("1º de dezembro") | IA | A linha vai **sempre para revisão**; um valor legível mas errado (`F0A`) nunca é enviado à IA |
| Sugerir o produto quando a descrição não bate | IA | O código precisa existir no cadastro; a sugestão é mostrada, **nunca aplicada** |

Se a IA falhar, passar do tempo (20 s, 1 nova tentativa), recusar, devolver um JSON inválido, ou se `OPENAI_API_KEY` não estiver definida, o envio funciona normalmente e aparecem as mensagens fixas. Provedor: OpenAI Responses API com esquema JSON estrito; modelo em `OPENAI_MODEL` (padrão `gpt-6-luna`).

## Por que Supabase

É um Postgres gerenciado com regras de verdade no banco: regra de exclusão contra sobreposição, chaves estrangeiras e checagens. Também oferece transações por meio de funções do Postgres, views para o que é calculado e um editor SQL onde qualquer número do dashboard pode ser recalculado ao vivo na apresentação. Tudo fica em SQL versionado em `supabase/migrations/`. O RLS está ligado em todas as tabelas, sem nenhuma política: só o servidor, com a chave secreta, lê ou grava, e nada no navegador acessa o banco.

## Como conferir um número do dashboard

O SQL não aparece na tela: quem usa o painel é o time comercial e a diretoria, e numa versão real esses números viriam do ERP. Para rastrear um número até o banco, abra o editor SQL do Supabase e rode a mesma função que a tela chama. Os parâmetros são sempre `(lote, filial, produto, de, até)`; `null` = sem filtro.

```sql
select * from dashboard_kpis(null, null, null, null, null);                    -- recebidas, cadastradas, em revisão, rejeitadas
select * from dashboard_rejections_by_reason(null, null, null, null, null);    -- barras de rejeição
select * from dashboard_branch_exception_rate(null, null, null, null, null);   -- insight da filial
select * from dashboard_avg_discount_by_category(null, null, null, null, null);
select * from dashboard_requester_exceptions(null, null, null, null, null);
select * from dashboard_kpis(1, 'F05', null, null, null);                      -- exemplo com filtros: lote 1, filial F05
```

Todas leem as linhas já filtradas de `dashboard_rows(...)`, definida em `supabase/migrations/004_dashboard.sql`. Para ver as linhas por trás de um número: `select * from dashboard_rows(null, null, null, null, null) where status = 'rejected';`.

## Como rodar localmente

Requisitos: Node 20+, [uv](https://docs.astral.sh/uv/) e um projeto Supabase com as migrations aplicadas.

```bash
cp .env.example .env.local          # preencha SUPABASE_URL, SUPABASE_SECRET_KEY (+ OPENAI_*, opcional)
# aplique supabase/migrations/*.sql em ordem (supabase db push, ou cole no SQL Editor)
cd backend && uv run --env-file ../.env.local python scripts/seed_reference.py   # produtos + filiais
cd frontend && npm ci
npx vercel dev                      # http://localhost:3000
```

No Windows sem o Modo de Desenvolvedor, o `vercel dev` não consegue criar links simbólicos. Nesse caso rode os dois serviços separados; em desenvolvimento o Next.js encaminha `/svc/api/*` para a porta 8000:

```bash
cd backend && uv run --env-file ../.env.local python -m uvicorn main:app --port 8000
cd frontend && npm run dev
```

Testes e checagens:

```bash
cd backend && uv run python -X utf8 -m pytest -q      # inclui o teste 76/35/39
cd frontend && npm run lint && npm run build
```

Conferências no banco (uma linha por lote; as três colunas precisam ser `true`):

```sql
select * from v_invariants;   -- totais fecham · cadastradas = linhas no ERP · linhas do ERP estão 'registered'
```

## Organização do repositório

```
backend/main.py              FastAPI: /svc/api/process, /svc/api/enrich/{id}, /svc/api/health
backend/app/                 reader, normalize, reasons, validate (função pura), pipeline, db, ai
backend/scripts/             seed_reference.py, export_reason_labels.py
backend/tests/               teste do arquivo fornecido, um teste por motivo, proteções da IA, arquivos de ensaio
frontend/app/                Enviar planilha, Lote, Dashboard, Promoções vigentes, /api/rows/{id}/approve|reject
supabase/migrations/         001 estrutura · 002 gravação do lote · 003 decisões · 004 dashboard · 005 notas da IA · 006 insight por filial ativa · 007 remove dashboard_sources
data/                        os 3 CSVs fornecidos (fictícios)
```

## Limitações conhecidas

- Sem login. O link é público, como permitido neste nível, então qualquer pessoa com ele pode aprovar ou rejeitar.
- Não é possível editar ou cancelar uma promoção cadastrada (na v2: uma coluna `cancelled_at`, nunca apagar).
- Nenhuma linha é corrigida sozinha: datas invertidas e preços suspeitos exigem um novo arquivo ou a decisão de uma pessoa.
- Nas regras, a comparação de descrição é exata (ignorando maiúsculas e espaços); a aproximação fica só como sugestão da IA.
- As explicações da IA são "melhor esforço" e chegam depois que as listas aparecem; linhas sem explicação mostram a mensagem fixa.
- Até 2 MB por arquivo, só `.csv`. A checagem contra promoções existentes lê no máximo 1000 linhas por consulta (limite de página do banco).
