# Sistema de Gestão de Salão de Beleza

Projeto Integrador de **Banco de Dados II** (2026.2), Bacharelado em
Engenharia de Computação, IFRJ Campus Niterói.

**Equipe:** Jean de Pinho Macedo, Vinícius Pontes Braga e Pietro Gomes Borges.

Base de dados relacional (PostgreSQL, no Supabase) para um salão de beleza:
clientes, profissionais, serviços, agendamentos, pagamentos e venda de
produtos. O repositório também traz a aplicação web que usa essa base.

## Entregas do Projeto Integrador

| APD | Conteúdo | Onde está |
|---|---|---|
| APD1 | Base relacional, carga de dados, consultas e subconsultas | `database/`, `docs/`, `evidencias/apd1/` |
| APD2 | Procedures, functions e triggers | `database/` (05 a 08), `docs/`, `evidencias/apd2/` |
| APD3 | Usuários, perfis, privilégios, RLS, auditoria e integridade | `database/apd3/`, `docs/`, `evidencias/apd3/` |
| APD4 | Módulo NoSQL: histórico do cliente e avaliações (MongoDB) | `database/apd4/`, `docs/`, `evidencias/apd4/` |
| APD7 | ETL e base analítica | (em breve) |

A documentação técnica (template do professor, atualizada a cada APD) está em
[`docs/Documentacao_Tecnica_BDII.docx`](docs/Documentacao_Tecnica_BDII.docx).

## Estrutura

```
database/
  01_criacao_tabelas.sql     criação das 7 tabelas e restrições
  02_insercao_dados.sql      carga de dados de teste (até 50 registros por tabela)
  03_consultas.sql           5 consultas simples, 5 com JOIN e 5 subconsultas
  04_testes_integridade.sql  testes das restrições (com ROLLBACK)
  05_functions.sql           3 functions
  06_procedures.sql          3 procedures
  07_triggers.sql            3 triggers (e suas funções fn_trg_)
  08_testes_apd2.sql         testes das rotinas da APD2 (com ROLLBACK)
  apd3/                      scripts da APD3 (00 a 07, 90, 91 e 99) e ambiente local de teste
  apd4/                      base NoSQL: criação, cargas, verificação, perfis e CRUD (MongoDB)
docs/
  Documentacao_Tecnica_BDII.docx
  modelo_logico.png          modelo lógico exportado
  modelo_logico.dot          fonte editável do diagrama (Graphviz)
  modelo_logico_apd3.png     modelo lógico com as tabelas criadas na APD3 (também .svg e .dot)
  apd3_politicas_administracao_seguranca_integridade.md   políticas da APD3 em detalhe
  modelo_nosql_apd4.png      modelo de documentos da APD4 (também .dot)
evidencias/apd1/             saída da execução dos scripts da APD1
evidencias/apd2/             saída da execução dos scripts da APD2 e prints
evidencias/apd3/             saídas da APD3: local/ (PostgreSQL local) e supabase/
evidencias/apd4/             saída da execução dos scripts da APD4 e prints
backend/                     API REST (Node.js + Express + pg) e conexão com o MongoDB
frontend/                    aplicação React (Vite)
```

## Base de dados (APD1)

Tabelas: `cliente`, `profissional`, `servico`, `produto`, `agendamento`,
`pagamento` e `venda_produto`.

![Modelo lógico](docs/modelo_logico.png)

### Como recriar a base

No **SQL Editor do Supabase** (ou em qualquer PostgreSQL com `psql -f`),
execute os scripts nesta ordem:

1. `database/01_criacao_tabelas.sql` (**atenção:** apaga e recria as tabelas)
2. `database/02_insercao_dados.sql` (o SELECT final mostra a contagem por tabela)
3. `database/05_functions.sql`
4. `database/06_procedures.sql`
5. `database/07_triggers.sql`
6. `database/03_consultas.sql`
7. `database/04_testes_integridade.sql` e `database/08_testes_apd2.sql`
   (opcionais, um bloco por vez)

O 01 apaga as tabelas e, junto com elas, os triggers. Por isso, sempre que
recriar a base, execute de novo os scripts 05, 06 e 07.

Também é possível recriar a base pelo back-end, com `npm run db:init`
(executa os scripts 01, 02, 05, 06 e 07 na base configurada no `.env`).

## Tarefas e automatizações (APD2)

| Tipo | Nome | O que faz |
|---|---|---|
| Function | `fn_horario_disponivel` | Diz se o profissional está livre, considerando a duração do serviço |
| Function | `fn_comissao_profissional` | Comissão do profissional em um período |
| Function | `fn_total_gasto_cliente` | Total gasto pelo cliente em serviços e produtos |
| Procedure | `sp_concluir_atendimento` | Conclui o agendamento e registra o pagamento na mesma operação |
| Procedure | `sp_repor_estoque` | Soma a reposição ao estoque e devolve o estoque atualizado |
| Procedure | `sp_cancelar_agendamentos_expirados` | Cancela agendamentos com data passada que ficaram pendentes |
| Trigger | `trg_venda_estoque` | Baixa e estorno de estoque nas vendas, com bloqueio de estoque insuficiente |
| Trigger | `trg_pagamento_valida` | Só aceita pagamento de atendimento concluído e confere valor e desconto |
| Trigger | `trg_agendamento_regras` | Preenche o valor, bloqueia serviço inativo e conflito de horário |

Detalhes e justificativas na seção 3 da documentação técnica.

## Administração, segurança e integridade (APD3)

| Item da APD3 | Onde está |
|---|---|
| (i) Criação dos usuários | [`database/apd3/01_perfis_e_usuarios.sql`](database/apd3/01_perfis_e_usuarios.sql) |
| (ii) Papéis, perfis e privilégios | [`05_privilegios.sql`](database/apd3/05_privilegios.sql) (tabela, coluna e rotina), [`06_rls.sql`](database/apd3/06_rls.sql) (linhas), [`04_visoes.sql`](database/apd3/04_visoes.sql), [`03_auditoria.sql`](database/apd3/03_auditoria.sql), [`02_integridade.sql`](database/apd3/02_integridade.sql) e [`07_administracao.sql`](database/apd3/07_administracao.sql) |
| (iii) Documentação | Seção 4 de [`docs/Documentacao_Tecnica_BDII.docx`](docs/Documentacao_Tecnica_BDII.docx) e [`docs/apd3_politicas_administracao_seguranca_integridade.md`](docs/apd3_politicas_administracao_seguranca_integridade.md) |
| (iv) Evidências | [`evidencias/apd3/`](evidencias/apd3/), com os scripts [`00`](database/apd3/00_diagnostico.sql) (diagnóstico antes e depois), [`90`](database/apd3/90_testes_acesso_e_operacao.sql) (97 testes de acesso e operação) e [`91`](database/apd3/91_inventario.sql) (inventário) |

| Perfil | Usuário | Pode | Não pode |
|---|---|---|---|
| `perfil_gerente` | `gerente_salao` | Ler e alterar todos os dados de negócio, rodar todas as rotinas | DDL, `TRUNCATE`, ler a trilha de auditoria |
| `perfil_recepcao` | `recepcao_salao` | Clientes, agendamentos, pagamentos e vendas | Excluir, ver comissão, digitar valores |
| `perfil_profissional` | `profissional_salao` | Ver e concluir só a própria agenda (RLS) | Ver agenda de colegas e contato de clientes |
| `perfil_relatorios` | `analista_salao` | Views agregadas, sem dado pessoal | Ler tabelas |
| `perfil_auditoria` | `auditor_salao` | Trilha de auditoria e inventário de privilégios | Ler dados do negócio |
| `perfil_backup` | `backup_salao` | Ler tudo para o `pg_dump` | Gravar qualquer coisa |

Também: API automática do Supabase fechada, rotinas com `EXECUTE` só para
quem usa e `search_path` fixo, trilha de auditoria somente inclusão (sem
copiar valores), 8 restrições `CHECK` novas e limites de conexão, tempo e
validade para cada conta. Como aplicar no Supabase:
[`database/apd3/README.md`](database/apd3/README.md).

O `01_criacao_tabelas.sql` apaga as tabelas e, com elas, o que a APD3 criou
sobre elas. Depois de recriar a base, rode `database/apd3/99_reverter.sql` e
de novo os scripts 01 a 07 da APD3.

## Base NoSQL (APD4)

MongoDB, com duas coleções que complementam a base relacional:
`historico_clientes` (um documento por cliente, com atendimentos e compras
embutidos) e `avaliacoes` (avaliação de cada atendimento concluído).

```bash
cd backend
npm install
npm run nosql:init        # cria as coleções, carrega os dados e verifica
```

Modelo, justificativas e passo a passo no Atlas:
[`database/apd4/README.md`](database/apd4/README.md).

## Aplicação web

Pré-requisitos: Node.js 20.19 ou superior e a *connection string* do Supabase
(**Project Settings → Database → Connection pooling**), no formato
`postgresql://postgres.<ref>:<senha>@aws-<n>-<regiao>.pooler.supabase.com:5432/postgres`.

```bash
cd backend
npm install
cp .env.example .env      # edite com a sua DATABASE_URL e a porta
npm start                 # API em http://localhost:3001
npm run db:consultas      # roda as consultas de demonstração no terminal
```

```bash
cd frontend
npm install
npm run dev               # normalmente http://localhost:5173
```

Telas: **Clientes** (CRUD), **Agendamentos** (CRUD com cliente,
profissional e serviço) e **Consultas** (cliente por nome, agenda por
profissional, agenda por período e clientes que nunca agendaram).

Nunca suba o arquivo `.env` nem senhas para o GitHub. Ele já está no
`.gitignore`.
