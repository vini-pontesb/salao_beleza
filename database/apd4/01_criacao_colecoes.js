// =====================================================================
// 01_criacao_colecoes.js
// Projeto Integrador de Banco de Dados II (APD4) - IFRJ Campus Niterói
// Solução: Sistema de Gestão de Salão de Beleza
// Equipe: Jean de Pinho Macedo, Vinícius Pontes Braga e Pietro Gomes Borges
// SGBD: MongoDB 8.0 (Atlas)
//
// Cria as 2 coleções da base NoSQL, com validação de esquema
// ($jsonSchema) e índices, e 1 view:
//   historico_clientes           um documento por cliente, com os
//                                atendimentos e as compras embutidos
//                                (dados da base relacional)
//   avaliacoes                   uma avaliação por atendimento concluído
//                                (dados que não existem na relacional)
//   vw_satisfacao_profissionais  médias por profissional, sem nenhum dado
//                                de cliente (perfil de relatórios)
//
// Uso (a partir de backend/):
//   npm run nosql:estrutura   cria o que falta e atualiza as regras, sem
//                             apagar dados
//   npm run nosql:reset       apaga as 2 coleções, recria e recarrega
// =====================================================================
const { conectar, desconectar, COLECOES, NOME_BANCO } = require('../../backend/mongo');

// ---------------------------------------------------------------------
// Partes que se repetem nos dois esquemas.
// Nome e categoria são copiados da base relacional para que a leitura
// não precise de junção; o id continua junto para achar o original.
// ---------------------------------------------------------------------
const CATEGORIAS_SERVICO = ['Cabelo', 'Barba', 'Unhas', 'Estética', 'Maquiagem', 'Depilação'];
const FORMAS_PAGAMENTO = ['dinheiro', 'pix', 'debito', 'credito'];

// Nome vazio ou só com espaços é recusado, como nos CHECKs da APD3.
const NOME = { bsonType: 'string', pattern: '\\S' };

const profissional = {
  bsonType: 'object',
  required: ['id_profissional', 'nome'],
  properties: {
    id_profissional: { bsonType: 'int' },
    nome: NOME,
  },
};

const servico = {
  bsonType: 'object',
  required: ['id_servico', 'nome', 'categoria'],
  properties: {
    id_servico: { bsonType: 'int' },
    nome: NOME,
    categoria: { enum: CATEGORIAS_SERVICO },
  },
};

// ---------------------------------------------------------------------
// historico_clientes
// Junta cliente, agendamento, pagamento, serviço, profissional, venda e
// produto. As regras repetem as da base relacional (CHECKs da APD1 e da
// APD3 e trigger de pagamento da APD2), para a cópia não aceitar o que a
// origem recusa.
// ---------------------------------------------------------------------
const atendimento = {
  bsonType: 'object',
  required: ['id_agendamento', 'data_hora', 'status', 'servico', 'profissional'],
  properties: {
    id_agendamento: { bsonType: 'int' },
    data_hora: { bsonType: 'date' },
    status: { enum: ['agendado', 'concluido', 'cancelado'] },
    valor: { bsonType: 'decimal', minimum: 0 },
    servico,
    profissional,
    pagamento: {
      bsonType: 'object',
      required: ['forma', 'valor_pago', 'desconto', 'parcelas', 'data_hora'],
      properties: {
        forma: { enum: FORMAS_PAGAMENTO },
        valor_pago: { bsonType: 'decimal', minimum: 0, exclusiveMinimum: true },
        desconto: { bsonType: 'decimal', minimum: 0 },
        parcelas: { bsonType: 'int', minimum: 1, maximum: 6 },
        data_hora: { bsonType: 'date' },
      },
      // Parcelamento só no crédito (ck_pagamento_parcelas).
      anyOf: [{ properties: { forma: { enum: ['credito'] } } }, { properties: { parcelas: { enum: [1] } } }],
    },
  },
  allOf: [
    // Só atendimento concluído pode ter pagamento (trg_pagamento_valida).
    { anyOf: [{ properties: { status: { enum: ['concluido'] } } }, { not: { required: ['pagamento'] } }] },
    // Atendimento concluído precisa ter valor (ck_agendamento_concluido_com_valor).
    { anyOf: [{ properties: { status: { enum: ['agendado', 'cancelado'] } } }, { required: ['valor'] }] },
  ],
};

const compra = {
  bsonType: 'object',
  required: ['id_venda', 'data_venda', 'quantidade', 'valor_unitario', 'forma_pagamento', 'produto'],
  properties: {
    id_venda: { bsonType: 'int' },
    data_venda: { bsonType: 'date' },
    quantidade: { bsonType: 'int', minimum: 1 },
    valor_unitario: { bsonType: 'decimal', minimum: 0, exclusiveMinimum: true },
    forma_pagamento: { enum: FORMAS_PAGAMENTO },
    produto: {
      bsonType: 'object',
      required: ['id_produto', 'nome', 'marca', 'categoria'],
      properties: {
        id_produto: { bsonType: 'int' },
        nome: NOME,
        marca: NOME,
        categoria: { bsonType: 'string' },
      },
    },
    profissional, // quem indicou o produto (opcional)
  },
};

const historicoClientes = {
  validador: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['_id', 'nome', 'atendimentos', 'compras', 'sincronizado_em'],
      properties: {
        _id: { bsonType: 'int', description: 'id_cliente da base relacional' },
        nome: NOME,
        atendimentos: { bsonType: 'array', items: atendimento },
        compras: { bsonType: 'array', items: compra },
        sincronizado_em: { bsonType: 'date' },
      },
    },
  },
  indices: [
    { name: 'ix_historico_nome', key: { nome: 1 } },
    // Um agendamento não pode aparecer no histórico de dois clientes. O
    // filtro deixa de fora quem ainda não tem atendimento: sem ele, as
    // listas vazias contariam como valores repetidos.
    {
      name: 'uq_historico_agendamento',
      key: { 'atendimentos.id_agendamento': 1 },
      unique: true,
      partialFilterExpression: { 'atendimentos.id_agendamento': { $exists: true } },
    },
    {
      name: 'ix_historico_profissional_data',
      key: { 'atendimentos.profissional.id_profissional': 1, 'atendimentos.data_hora': -1 },
    },
  ],
};

// ---------------------------------------------------------------------
// avaliacoes
// Só a parte comum é obrigatória. comentario, tags e resposta existem
// quando fazem sentido, e os nomes dentro de criterios mudam conforme o
// tipo de serviço (unhas tem "higiene", maquiagem tem "fixacao"...).
// Do cliente entram só o id e o primeiro nome, o mesmo limite adotado em
// agenda.vw_minha_agenda (APD3).
// ---------------------------------------------------------------------
const avaliacoes = {
  validador: {
    $jsonSchema: {
      bsonType: 'object',
      required: ['id_agendamento', 'cliente', 'profissional', 'servico', 'nota', 'data_avaliacao'],
      properties: {
        id_agendamento: { bsonType: 'int' },
        cliente: {
          bsonType: 'object',
          required: ['id_cliente', 'primeiro_nome'],
          properties: {
            id_cliente: { bsonType: 'int' },
            primeiro_nome: NOME,
          },
        },
        profissional,
        servico,
        nota: { bsonType: 'int', minimum: 1, maximum: 5 },
        criterios: {
          bsonType: 'object',
          additionalProperties: { bsonType: 'int', minimum: 1, maximum: 5 },
        },
        comentario: { bsonType: 'string', minLength: 1, maxLength: 1000 },
        tags: { bsonType: 'array', uniqueItems: true, items: { bsonType: 'string' } },
        resposta: {
          bsonType: 'object',
          required: ['texto', 'data'],
          properties: {
            texto: { bsonType: 'string', minLength: 1 },
            data: { bsonType: 'date' },
          },
        },
        data_avaliacao: { bsonType: 'date' },
      },
    },
  },
  indices: [
    // Cada atendimento recebe no máximo uma avaliação.
    { name: 'uq_avaliacao_agendamento', key: { id_agendamento: 1 }, unique: true },
    {
      name: 'ix_avaliacao_profissional_data',
      key: { 'profissional.id_profissional': 1, data_avaliacao: -1 },
    },
    { name: 'ix_avaliacao_cliente', key: { 'cliente.id_cliente': 1 } },
    { name: 'ix_avaliacao_tags', key: { tags: 1 } },
    // Busca por palavra no comentário, com as regras do português.
    { name: 'tx_avaliacao_comentario', key: { comentario: 'text' }, default_language: 'portuguese' },
  ],
};

// ---------------------------------------------------------------------
// vw_satisfacao_profissionais
// Mesma ideia das views do schema relatorios (APD3): quem faz relatório
// lê o resultado agregado e não precisa de acesso às avaliações.
// ---------------------------------------------------------------------
const satisfacaoProfissionais = [
  {
    $group: {
      _id: '$profissional.id_profissional',
      profissional: { $first: '$profissional.nome' },
      avaliacoes: { $sum: 1 },
      nota_media: { $avg: '$nota' },
      notas_baixas: { $sum: { $cond: [{ $lte: ['$nota', 2] }, 1, 0] } },
      respondidas: { $sum: { $cond: [{ $ifNull: ['$resposta', false] }, 1, 0] } },
    },
  },
  {
    $project: {
      _id: 0,
      id_profissional: '$_id',
      profissional: 1,
      avaliacoes: 1,
      nota_media: { $round: ['$nota_media', 2] },
      notas_baixas: 1,
      respondidas: 1,
    },
  },
  { $sort: { nota_media: -1, avaliacoes: -1, id_profissional: 1 } },
];

async function criarView(db, nome, origem, pipeline) {
  const existe = await db.listCollections({ name: nome }).hasNext();
  if (existe) await db.command({ collMod: nome, viewOn: origem, pipeline });
  else await db.createCollection(nome, { viewOn: origem, pipeline });
  console.log(`${nome}: view ${existe ? 'atualizada' : 'criada'} sobre ${origem}`);
}

// ---------------------------------------------------------------------
async function criarColecao(db, nome, { validador, indices }) {
  const existe = await db.listCollections({ name: nome }).hasNext();
  const regras = { validator: validador, validationLevel: 'strict', validationAction: 'error' };

  if (existe) {
    await db.command({ collMod: nome, ...regras });
  } else {
    await db.createCollection(nome, regras);
  }
  await db.collection(nome).createIndexes(indices);

  console.log(`${nome}: ${existe ? 'regras atualizadas' : 'coleção criada'}`);
  for (const i of await db.collection(nome).indexes()) {
    console.log(`  índice ${i.name}${i.unique ? ' (único)' : ''}`);
  }
}

async function main() {
  const db = await conectar();
  console.log(`Banco: ${NOME_BANCO}\n`);

  if (process.argv.includes('--recriar')) {
    for (const nome of [COLECOES.satisfacao, COLECOES.historico, COLECOES.avaliacoes]) {
      await db.collection(nome).drop();
      console.log(`${nome}: apagada`);
    }
    console.log();
  }
  await criarColecao(db, COLECOES.historico, historicoClientes);
  await criarColecao(db, COLECOES.avaliacoes, avaliacoes);
  await criarView(db, COLECOES.satisfacao, COLECOES.avaliacoes, satisfacaoProfissionais);
}

main()
  .catch((err) => {
    const semPermissao = err.code === 13;
    console.error('ERRO:', semPermissao
      ? 'a conta do MONGODB_URI precisa de readWrite e dbAdmin neste banco (ver README da APD4).'
      : err.message);
    process.exitCode = 1;
  })
  .finally(desconectar);
