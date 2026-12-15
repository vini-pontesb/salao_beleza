// =====================================================================
// 02_carga_historico_clientes.js
// Projeto Integrador de Banco de Dados II (APD4) - IFRJ Campus Niterói
//
// Lê as 7 tabelas da base relacional (PostgreSQL/Supabase), monta um
// documento por cliente e grava em historico_clientes. No PostgreSQL só
// lê, dentro de uma transação READ ONLY: mesmo que a conta do .env possa
// escrever, esta carga não consegue alterar a base relacional.
//
// Pode ser executado de novo quando quiser atualizar a cópia: cada
// documento é substituído pela versão atual da base relacional, que é a
// fonte oficial desses dados. Por isso, alterações feitas direto no
// MongoDB nesta coleção são desfeitas pela próxima carga.
//
// Telefone, e-mail, data de nascimento e comissão ficam só na base
// relacional (minimização de dados, a mesma política da APD3).
//
// Uso (a partir de backend/):  npm run nosql:historico
// =====================================================================
const { conectar, desconectar, COLECOES, Decimal128 } = require('../../backend/mongo');
const pool = require('../../backend/db');

// As colunas de data do PostgreSQL guardam a hora do salão, sem fuso. O
// AT TIME ZONE informa que é hora de Brasília, e o MongoDB recebe o
// instante certo (ele guarda datas em UTC). Agendamento sem hora entra
// como 00:00.
const SQL_CLIENTES = 'SELECT id_cliente, nome FROM cliente ORDER BY id_cliente';

const SQL_ATENDIMENTOS = `
  SELECT a.id_cliente, a.id_agendamento, a.status, a.valor,
         (a.data_agendamento + COALESCE(a.hora, '00:00')::time)
             AT TIME ZONE 'America/Sao_Paulo' AS data_hora,
         s.id_servico, s.nome AS servico, s.categoria,
         p.id_profissional, p.nome AS profissional,
         g.forma_pagamento, g.valor_pago, g.desconto, g.parcelas,
         g.data_hora_pagamento AT TIME ZONE 'America/Sao_Paulo' AS data_hora_pagamento
    FROM agendamento a
    JOIN servico      s ON s.id_servico      = a.id_servico
    JOIN profissional p ON p.id_profissional = a.id_profissional
    LEFT JOIN pagamento g ON g.id_agendamento = a.id_agendamento
   ORDER BY a.data_agendamento, a.hora`;

const SQL_COMPRAS = `
  SELECT v.id_cliente, v.id_venda, v.quantidade, v.valor_unitario, v.forma_pagamento,
         v.data_venda AT TIME ZONE 'America/Sao_Paulo' AS data_venda,
         d.id_produto, d.nome AS produto, d.marca, d.categoria,
         p.id_profissional, p.nome AS profissional
    FROM venda_produto v
    JOIN produto d ON d.id_produto = v.id_produto
    LEFT JOIN profissional p ON p.id_profissional = v.id_profissional
   ORDER BY v.data_venda`;

// NUMERIC vira Decimal128, que guarda centavos sem erro de arredondamento.
const dinheiro = (texto) => Decimal128.fromString(texto);

function montarAtendimento(linha) {
  const doc = {
    id_agendamento: linha.id_agendamento,
    data_hora: linha.data_hora,
    status: linha.status,
    servico: { id_servico: linha.id_servico, nome: linha.servico, categoria: linha.categoria },
    profissional: { id_profissional: linha.id_profissional, nome: linha.profissional },
  };
  // Campo sem valor não é gravado (no lugar do NULL da base relacional).
  if (linha.valor !== null) doc.valor = dinheiro(linha.valor);
  if (linha.forma_pagamento !== null) {
    doc.pagamento = {
      forma: linha.forma_pagamento,
      valor_pago: dinheiro(linha.valor_pago),
      desconto: dinheiro(linha.desconto),
      parcelas: linha.parcelas,
      data_hora: linha.data_hora_pagamento,
    };
  }
  return doc;
}

function montarCompra(linha) {
  const doc = {
    id_venda: linha.id_venda,
    data_venda: linha.data_venda,
    quantidade: linha.quantidade,
    valor_unitario: dinheiro(linha.valor_unitario),
    forma_pagamento: linha.forma_pagamento,
    produto: {
      id_produto: linha.id_produto,
      nome: linha.produto,
      marca: linha.marca,
      categoria: linha.categoria,
    },
  };
  if (linha.id_profissional !== null) {
    doc.profissional = { id_profissional: linha.id_profissional, nome: linha.profissional };
  }
  return doc;
}

// As 3 consultas veem a mesma foto da base (REPEATABLE READ), ainda que
// alguém grave um agendamento no meio da leitura.
async function lerBaseRelacional() {
  const pg = await pool.connect();
  try {
    await pg.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const clientes = (await pg.query(SQL_CLIENTES)).rows;
    const atendimentos = (await pg.query(SQL_ATENDIMENTOS)).rows;
    const compras = (await pg.query(SQL_COMPRAS)).rows;
    await pg.query('COMMIT');
    return { clientes, atendimentos, compras };
  } finally {
    pg.release(true);
  }
}

async function main() {
  const { clientes, atendimentos, compras } = await lerBaseRelacional();
  if (clientes.length === 0) throw new Error('A tabela cliente está vazia; nada foi alterado no MongoDB.');

  // Um documento por cliente. O _id é o próprio id_cliente.
  const agora = new Date();
  const documentos = new Map();
  for (const c of clientes) {
    documentos.set(c.id_cliente, {
      _id: c.id_cliente, nome: c.nome, atendimentos: [], compras: [], sincronizado_em: agora,
    });
  }
  for (const a of atendimentos) documentos.get(a.id_cliente).atendimentos.push(montarAtendimento(a));
  for (const v of compras) documentos.get(v.id_cliente).compras.push(montarCompra(v));

  const db = await conectar();
  const historico = db.collection(COLECOES.historico);

  // Retira do MongoDB quem não existe mais na origem e grava os demais.
  const removidos = await historico.deleteMany({ _id: { $nin: [...documentos.keys()] } });
  const gravados = await historico.bulkWrite(
    [...documentos.values()].map((doc) => ({
      replaceOne: { filter: { _id: doc._id }, replacement: doc, upsert: true },
    }))
  );

  console.log(`Lidos do PostgreSQL: ${clientes.length} clientes, ${atendimentos.length} agendamentos, ${compras.length} vendas`);
  console.log(`historico_clientes: ${gravados.upsertedCount} inseridos, ${gravados.modifiedCount} atualizados, ${removidos.deletedCount} removidos`);
}

main()
  .catch((err) => {
    console.error('ERRO:', err.message);
    process.exitCode = 1;
  })
  .finally(() => Promise.all([desconectar(), pool.end()]));
