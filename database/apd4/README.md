# APD4 · Base de dados NoSQL (MongoDB)

Módulo escolhido: **histórico do cliente e avaliações de atendimento**. A base
NoSQL complementa a relacional, que continua sendo a fonte oficial dos dados
de operação do salão.

| Arquivo | O que faz |
|---|---|
| `01_criacao_colecoes.js` | Cria 2 coleções, com regras de validação e índices, e 1 view |
| `02_carga_historico_clientes.js` | Lê as 7 tabelas do PostgreSQL e monta um documento por cliente |
| `03_carga_avaliacoes.js` | Carrega as avaliações de teste de `dados_avaliacoes.json` |
| `04_verificacao.js` | 26 verificações: cópia, referências, regras e índices |
| `05_perfis_de_acesso.js` | Perfis da APD3 no MongoDB local, com 36 testes de acesso |
| `06_crud_avaliacoes.js` | Inserção, consulta, atualização e exclusão de avaliações |
| `../../backend/mongo.js` | Conexão com o MongoDB, lida do `.env` |

## 1. Por que um modelo orientado a documentos

| Dado | Na base relacional | No MongoDB | Ganho |
|---|---|---|---|
| Histórico do cliente | Espalhado em 7 tabelas; montar a ficha completa exige várias junções | Um documento por cliente, com as listas `atendimentos` e `compras` embutidas | A ficha inteira vem em uma leitura |
| Avaliação do atendimento | Não existe | Um documento por avaliação | Cada serviço tem seus critérios (higiene, fixação, conforto...), e comentário, tags e resposta só existem quando preenchidos. Em tabela, isso viraria colunas vazias ou tabelas auxiliares |

As duas abordagens do enunciado aparecem: `historico_clientes` mapeia
estruturas que já existem (abordagem 1) e `avaliacoes` acrescenta um dado novo
(abordagem 2).

## 2. Estrutura

![Modelo de documentos](../../docs/modelo_nosql_apd4.png)

### `historico_clientes` (50 documentos)

```js
{
  _id: 2,                                  // id_cliente
  nome: 'Bruno Lima',
  atendimentos: [
    {
      id_agendamento: 13,
      data_hora: ISODate('2026-06-12T13:30:00Z'),   // 10:30 em Brasília
      status: 'concluido',
      valor: Decimal128('50.00'),
      servico: { id_servico: 2, nome: 'Corte Masculino', categoria: 'Cabelo' },
      profissional: { id_profissional: 2, nome: 'Rafael Dias' },
      pagamento: { forma: 'pix', valor_pago: Decimal128('50.00'), desconto: Decimal128('0.00'),
                   parcelas: 1, data_hora: ISODate('2026-06-12T14:11:00Z') }
    }
    // ...
  ],
  compras: [
    {
      id_venda: 19,
      data_venda: ISODate('2026-07-18T20:50:00Z'),
      quantidade: 3,
      valor_unitario: Decimal128('39.90'),
      forma_pagamento: 'credito',
      produto: { id_produto: 41, nome: 'Balm para Barba 60g', marca: 'Barba Brava', categoria: 'Barba' },
      profissional: { id_profissional: 47, nome: 'Vitor Gomes' }
    }
  ],
  sincronizado_em: ISODate('2026-12-15T13:16:25Z')
}
```

### `avaliacoes` (30 documentos)

```js
{
  _id: ObjectId('...'),
  id_agendamento: 36,
  cliente: { id_cliente: 43, primeiro_nome: 'Mariana' },
  profissional: { id_profissional: 31, nome: 'Sabrina Correia' },
  servico: { id_servico: 26, nome: 'Esmaltação em Gel', categoria: 'Unhas' },
  nota: 2,
  data_avaliacao: ISODate('2026-10-06T19:00:00Z'),
  // opcionais
  criterios: { acabamento: 2, higiene: 4 },
  comentario: 'O gel levantou em uma semana e tive que refazer.',
  tags: ['durabilidade'],
  resposta: { texto: 'Lamentamos o ocorrido. A manutenção do gel fica por nossa conta.',
              data: ISODate('2026-10-07T12:20:00Z') }
}
```

### Decisões de modelagem

| Decisão | Motivo |
|---|---|
| Atendimentos e compras **embutidos** no cliente | São sempre lidos junto com o cliente e crescem devagar; o documento fica longe do limite de 16 MB |
| Avaliações em **coleção separada**, com referência | São consultadas também por profissional, tag e palavra, não só por cliente |
| Nome do serviço, do profissional e do produto copiados | Evita junção na leitura. Se um nome mudar na origem, a carga 02 atualiza o histórico. Nas avaliações, a carga 03 atualiza só as do arquivo de teste |
| `_id` do histórico igual ao `id_cliente` | Liga as duas bases e impede dois documentos para o mesmo cliente |
| `Decimal128` para dinheiro e `Date` para datas | Equivalem a `NUMERIC` e `TIMESTAMP`. O MongoDB guarda datas em UTC (3 horas à frente de Brasília) |
| Campo sem valor não é gravado | Substitui o `NULL` |

### Índices

| Coleção | Índice | Para quê |
|---|---|---|
| `historico_clientes` | `ix_historico_nome` | Buscar cliente pelo nome |
| | `uq_historico_agendamento` (único) | O mesmo agendamento não aparece em dois clientes |
| | `ix_historico_profissional_data` | Clientes atendidos por um profissional |
| `avaliacoes` | `uq_avaliacao_agendamento` (único) | No máximo uma avaliação por atendimento |
| | `ix_avaliacao_profissional_data` | Avaliações de um profissional, da mais nova para a mais antiga |
| | `ix_avaliacao_cliente` | Avaliações de um cliente |
| | `ix_avaliacao_tags` | Avaliações com uma tag |
| | `tx_avaliacao_comentario` (texto, português) | Busca por palavra no comentário |

## 3. Integridade e segurança (continuação da APD3)

| Política da APD3 | Como foi aplicada aqui |
|---|---|
| Restrições de integridade | O `$jsonSchema` repete as regras da base relacional: nome não vazio, status e formas de pagamento válidos, parcelamento só no crédito, concluído com valor, pagamento só de concluído |
| Minimização de dados pessoais | Telefone, e-mail, nascimento e comissão não são copiados. A avaliação guarda só o primeiro nome do cliente, como em `agenda.vw_minha_agenda` |
| Relatório sem dado pessoal | `vw_satisfacao_profissionais` mostra médias por profissional, sem cliente nem comentário |
| Privilégio mínimo | Mesmos perfis, com acesso por coleção (tabela abaixo). A carga lê o PostgreSQL em transação `READ ONLY` e funciona até com `backup_salao`, que só lê |
| Senhas fora do repositório | A conexão fica no `.env`, que não é versionado |

| Perfil | `historico_clientes` | `avaliacoes` | `vw_satisfacao_profissionais` |
|---|---|---|---|
| `perfil_gerente` | find | find, insert, update, remove | find |
| `perfil_recepcao` | find | find, insert, update | - |
| `perfil_relatorios` | - | - | find |
| `perfil_backup` | find | find | - |

Ninguém além da conta da equipe (`readWrite` e `dbAdmin`) grava em
`historico_clientes`, porque ela é cópia.

**Limites conhecidos.** `perfil_profissional` não tem conta no MongoDB: o
acesso dele depende de filtro por linha (RLS), e o recurso equivalente não
está disponível no plano gratuito do Atlas. Esse plano também não tem
auditoria de banco, então a trilha da APD3 cobre só a base relacional.

## 4. Como executar no Atlas

Requisitos: Node.js 20.19 ou mais novo e a base relacional criada (scripts da
APD1 e da APD2) e acessível pelo `DATABASE_URL`.

1. No [MongoDB Atlas](https://cloud.mongodb.com), crie um projeto e um cluster
   **Free**.
2. Em **Database & Network Access**, crie o usuário do banco da equipe. Em
   vez de um perfil geral, escolha privilégios específicos: `readWrite` e
   `dbAdmin`, os dois só no banco `salao_beleza`.
3. Na lista de IPs da mesma área, libere o IP de quem vai executar.
4. No cluster, em **Connect > Drivers**, copie a URI de conexão.
5. Em `backend/`, copie `.env.example` para `.env` (se ele já existe, só
   acrescente as linhas do MongoDB) e preencha `MONGODB_URI`. Se a senha tiver
   caractere especial (`@`, `/`, `:`...), gere outra só com letras e números.
6. Ainda em `backend/`:

```bash
npm install
npm run nosql:init
```

O resultado esperado na última linha é **26 de 26 verificações passaram**.

| Comando | O que faz |
|---|---|
| `npm run nosql:init` | Executa 01, 02, 03 e 04. Pode repetir: não apaga avaliação nova |
| `npm run nosql:reset` | **Apaga** as coleções e recria tudo do zero |
| `npm run nosql:estrutura` | Só o 01 |
| `npm run nosql:historico` | Só o 02 (atualizar a cópia) |
| `npm run nosql:avaliacoes` | Só o 03 |
| `npm run nosql:verificar` | Só o 04 |
| `npm run nosql:perfis` | Só o 05 (MongoDB local, com conta administradora) |
| `npm run nosql:crud` | Só o 06 (seção 5) |

### Perfis no Atlas

O Atlas não aceita criação de perfil por script. Para cada linha da tabela de
perfis da seção 3: **Database & Network Access > Custom Roles > Add New Custom
Role**, com as ações indicadas, o banco `salao_beleza` e a coleção. Depois crie
um usuário para cada perfil, com os nomes da APD3 (`gerente_salao`,
`recepcao_salao`, `analista_salao` e `backup_salao`).

Para o professor consultar a base, crie um usuário só com o perfil `read` no
banco `salao_beleza` e envie a senha por fora do repositório.

### Se der erro

| Mensagem | O que fazer |
|---|---|
| `MONGODB_URI não definida` | Falta a linha no `backend/.env` |
| `bad auth` / `Authentication failed` | Usuário ou senha errados na URI |
| `Server selection timed out` ou erro de TLS, como `SSL alert number 80` | O IP não está liberado no Atlas, ou o cluster está pausado (o Atlas pausa o gratuito depois de 30 dias sem conexão). Com a equipe, o `SSL alert number 80` apareceu quando o IP não estava liberado |
| `querySrv ECONNREFUSED` | O Node.js não conseguiu resolver o endereço `mongodb+srv://`. Aconteceu com o Node.js 24.14.0 no Windows e foi resolvido com a URI no formato `mongodb://`, com os três servidores do cluster (explicação abaixo). Se continuar, teste outra rede ou outro DNS |
| `precisa de readWrite e dbAdmin` | Falta o privilégio `dbAdmin` (passo 2) |

No formato `mongodb://`, os três servidores do cluster vão na própria URI,
separados por vírgula e com a porta 27017. Também é preciso informar
`tls=true`, `authSource=admin` e o `replicaSet` do cluster, que o formato
`mongodb+srv://` preenche sozinho. A URI completa fica só no `.env`.

## 5. Operações CRUD

O `06_crud_avaliacoes.js` trabalha na coleção `avaliacoes`. A
`historico_clientes` só é lida: ela é cópia da base relacional, e o que fosse
alterado nela seria desfeito pela próxima carga 02.

| ID | Operação no salão | Comando do MongoDB | Resultado esperado |
|---|---|---|---|
| INS-01 | Cliente avalia o atendimento 6 | `insertOne` | De 30 para 31 avaliações |
| INS-02 | Segunda avaliação do mesmo atendimento | `insertOne` | Recusada pelo índice único (código 11000) |
| INS-03 | Avaliação com nota 6 | `insertOne` | Recusada pela validação (código 121) |
| INS-04 | Avaliação de atendimento cancelado | `findOne` no histórico | Recusada pelo script, antes de gravar |
| CON-01 | Ver a avaliação de um atendimento | `findOne` | Avaliação do atendimento 19 |
| CON-02 | Ver as avaliações de um profissional | `find` + `sort` | Da mais nova para a mais antiga |
| CON-03 | Filtrar por tag | `find` em lista | Avaliações com a tag "durabilidade" |
| CON-04 | Procurar palavra no comentário | `$text` | "ressecado" também encontra "ressecou" |
| CON-05 | Ver reclamações sem resposta | `$lte` e `$exists` | Avaliação do atendimento 19 |
| CON-06 | Comparar os profissionais | `find` na view | As 5 menores médias |
| CON-07 | Saber a quem pedir avaliação | `aggregate` com `$lookup` | Atendimentos concluídos sem avaliação |
| ATU-01 | Cliente corrige a própria avaliação | `updateOne` com `$set` e `$addToSet` | Só os campos citados mudam |
| ATU-02 | Gerente responde à reclamação | `updateOne` com `$set` | Campo `resposta` criado; a view passa a contar 1 respondida |
| ATU-03 | Segunda resposta à mesma avaliação | `updateOne` com filtro `$exists` | Nada muda; a primeira resposta é mantida |
| ATU-04 | Trocar a nota por 0 | `updateOne` | Recusada pela validação (código 121) |
| EXC-01 | Gerente retira a resposta | `updateOne` com `$unset` | Só o campo sai; a avaliação continua |
| EXC-02 | Gerente exclui a avaliação do atendimento 6 | `deleteOne` | De 31 para 30 avaliações |
| EXC-03 | Procurar a avaliação excluída | `findOne` | Não encontrada |

Em `backend/`, depois do `npm run nosql:init`:

```bash
npm run nosql:crud                  # as 4 etapas, em ordem
npm run nosql:crud -- inserir       # ou uma etapa por vez
npm run nosql:crud -- consultar
npm run nosql:crud -- atualizar
npm run nosql:crud -- excluir
```

O resultado esperado da execução completa é **19 de 19 conferências passaram**.
Ela termina com a base igual à do início e pode ser repetida. A execução por
etapas serve para ver cada alteração no Atlas antes de passar para a próxima;
nela, `atualizar` depende de `inserir`, e `excluir` desfaz as duas.

A demonstração usa a conta da equipe, que tem `readWrite`. No uso real valem
os perfis da seção 3: recepção e gerência incluem e alteram, e só a gerência
exclui.

## 6. Evidências

Saídas dos scripts, em ambiente local: [criação, carga e verificação](../../evidencias/apd4/01_criacao_carga_verificacao.txt)
e [perfis de acesso](../../evidencias/apd4/02_perfis_de_acesso.txt).

Saída do CRUD, no Atlas (MongoDB 8.0.40), em 16/12/2026:
[operações CRUD](../../evidencias/apd4/03_crud_avaliacoes.txt), com 19 de 19
conferências.

Prints da base no Atlas, em [`evidencias/apd4/prints/`](../../evidencias/apd4/prints/):

| Print | O que mostra |
|---|---|
| [`01_usuario_privilegios.png`](../../evidencias/apd4/prints/01_usuario_privilegios.png) | Cadastro do usuário do banco, com o privilégio `readWrite` só em `salao_beleza` (antes de incluir o `dbAdmin`) |
| [`02_banco_colecoes.png`](../../evidencias/apd4/prints/02_banco_colecoes.png) | Banco `salao_beleza` com as 2 coleções e a view |
| [`03_historico_lista.png`](../../evidencias/apd4/prints/03_historico_lista.png) | `historico_clientes` com 50 documentos e 4 índices |
| [`04_historico_filtro.png`](../../evidencias/apd4/prints/04_historico_filtro.png) | Ficha de um cliente em uma única consulta, `{_id: 2}` |
| [`05_historico_atendimento.png`](../../evidencias/apd4/prints/05_historico_atendimento.png) | Atendimento embutido no documento do cliente |
| [`06_historico_servico.png`](../../evidencias/apd4/prints/06_historico_servico.png) | Serviço embutido no atendimento |
| [`07_historico_profissional_pagamento.png`](../../evidencias/apd4/prints/07_historico_profissional_pagamento.png) | Profissional e pagamento embutidos no atendimento |
| [`08_avaliacoes_lista.png`](../../evidencias/apd4/prints/08_avaliacoes_lista.png) | `avaliacoes` sem filtro, com 30 documentos e 6 índices |
| [`09_view_satisfacao.png`](../../evidencias/apd4/prints/09_view_satisfacao.png) | View `vw_satisfacao_profissionais`, com 18 profissionais (o contador da aba mostra 0; o total está em "1 – 18 of 18") |
| [`10_crud_inserir.png`](../../evidencias/apd4/prints/10_crud_inserir.png) | Avaliação do agendamento 6, depois de `inserir`: nota 4 |
| [`11_crud_atualizar.png`](../../evidencias/apd4/prints/11_crud_atualizar.png) | Depois de `atualizar`: a 6 corrigida, com nota 5, e a 19 com `resposta` |
| [`12_crud_excluir.png`](../../evidencias/apd4/prints/12_crud_excluir.png) | Depois de `excluir`: só a 19, sem `resposta` |

Os prints 10 a 12 são de uma execução por etapas, feita no mesmo dia da saída
em texto. Por isso, o `_id` e o horário da avaliação 6 são diferentes nos dois.
