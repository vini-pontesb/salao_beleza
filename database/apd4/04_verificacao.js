// =====================================================================
// 04_verificacao.js
// Projeto Integrador de Banco de Dados II (APD4) - IFRJ Campus Niterói
//
// Confere a base NoSQL depois da criação e das cargas:
//   1) a cópia bate com a base relacional (quantidades e valores);
//   2) toda avaliação aponta para um atendimento concluído;
//   3) as regras de validação aceitam documento correto e recusam o
//      inválido;
//   4) as consultas previstas usam os índices.
//
// Não deixa nada gravado: todo documento de teste aceito é apagado na
// hora.
//
// Uso (a partir de backend/):  npm run nosql:verificar
// =====================================================================
const { conectar, desconectar, COLECOES, Decimal128 } = require('../../backend/mongo');
const pool = require('../../backend/db');

let falhas = 0;
let total = 0;
function conferir(descricao, ok, detalhe) {
  total += 1;
  if (!ok) falhas += 1;
  console.log(`  ${ok ? 'OK    ' : 'FALHOU'} ${descricao}${detalhe ? `: ${detalhe}` : ''}`);
}

// ---------------------------------------------------------------------
// 1) MongoDB x PostgreSQL
// ---------------------------------------------------------------------
const SQL_TOTAIS = `
  SELECT (SELECT COUNT(*) FROM cliente)::int       AS clientes,
         (SELECT COUNT(*) FROM agendamento)::int   AS atendimentos,
         (SELECT COUNT(*) FROM pagamento)::int     AS pagamentos,
         (SELECT COUNT(*) FROM venda_produto)::int AS compras`;

// Mesmo cálculo da fn_total_gasto_cliente (APD2).
const SQL_GASTO = `
  SELECT c.id_cliente,
         COALESCE((SELECT SUM(g.valor_pago) FROM agendamento a JOIN pagamento g USING (id_agendamento)
                    WHERE a.id_cliente = c.id_cliente), 0)
       + COALESCE((SELECT SUM(v.quantidade * v.valor_unitario) FROM venda_produto v
                    WHERE v.id_cliente = c.id_cliente), 0) AS total
    FROM cliente c`;

async function conferirCopia(historico) {
  console.log('\n1) Cópia x base relacional');
  const pg = (await pool.query(SQL_TOTAIS)).rows[0];
  const [mongo] = await historico.aggregate([
    {
      $group: {
        _id: null,
        clientes: { $sum: 1 },
        atendimentos: { $sum: { $size: '$atendimentos' } },
        pagamentos: {
          $sum: { $size: { $filter: { input: '$atendimentos', cond: { $ifNull: ['$$this.pagamento', false] } } } },
        },
        compras: { $sum: { $size: '$compras' } },
      },
    },
  ]).toArray();
  for (const item of Object.keys(pg)) {
    conferir(item, mongo && mongo[item] === pg[item], `PostgreSQL ${pg[item]}, MongoDB ${mongo ? mongo[item] : 0}`);
  }

  const gastoPg = new Map((await pool.query(SQL_GASTO)).rows.map((r) => [r.id_cliente, Number(r.total)]));
  const gastoMongo = await historico.aggregate([
    {
      $project: {
        total: {
          $add: [
            { $sum: '$atendimentos.pagamento.valor_pago' },
            {
              $sum: {
                $map: { input: '$compras', in: { $multiply: ['$$this.quantidade', '$$this.valor_unitario'] } },
              },
            },
          ],
        },
      },
    },
  ]).toArray();
  const diferentes = gastoMongo.filter((d) => Number(d.total.toString()) !== gastoPg.get(d._id));
  conferir('total gasto por cliente', gastoMongo.length === gastoPg.size && diferentes.length === 0,
    `${gastoMongo.length - diferentes.length} de ${gastoPg.size} clientes iguais`);
}

// ---------------------------------------------------------------------
// 2) Referências entre as coleções
// ---------------------------------------------------------------------
async function conferirReferencias(historico, avaliacoes) {
  console.log('\n2) Avaliações x histórico');
  let soltas = 0;
  const lista = await avaliacoes.find().toArray();
  for (const a of lista) {
    const dono = await historico.findOne({
      _id: a.cliente.id_cliente,
      atendimentos: { $elemMatch: { id_agendamento: a.id_agendamento, status: 'concluido' } },
    });
    if (!dono) soltas += 1;
  }
  conferir('avaliações ligadas a atendimento concluído', lista.length > 0 && soltas === 0,
    `${lista.length - soltas} de ${lista.length}`);
}

// ---------------------------------------------------------------------
// 3) Validação de esquema e índices únicos
// Cada caso parte de um documento válido e estraga uma coisa só.
// ---------------------------------------------------------------------
const DOC_INVALIDO = 121;
const CHAVE_DUPLICADA = 11000;

// Tenta incluir e devolve o código do erro (0 se o documento foi aceito).
async function tentarIncluir(colecao, doc) {
  try {
    const { insertedId } = await colecao.insertOne(doc);
    await colecao.deleteOne({ _id: insertedId });
    return 0;
  } catch (err) {
    if (err.code === DOC_INVALIDO || err.code === CHAVE_DUPLICADA) return err.code;
    throw err;
  }
}

async function aceita(colecao, descricao, doc) {
  const codigo = await tentarIncluir(colecao, doc);
  conferir(descricao, codigo === 0, codigo === 0 ? 'aceito' : `recusado (código ${codigo})`);
}

async function recusa(colecao, descricao, doc, codigoEsperado) {
  const codigo = await tentarIncluir(colecao, doc);
  conferir(descricao, codigo === codigoEsperado, codigo === 0 ? 'aceito' : `recusado (código ${codigo})`);
}

async function conferirRegras(historico, avaliacoes) {
  console.log('\n3) Regras de validação');
  const servico = { id_servico: 1, nome: 'Corte Feminino', categoria: 'Cabelo' };
  const profissional = { id_profissional: 1, nome: 'Marina Alves' };
  const data = new Date();
  const valor = Decimal128.fromString('80.00');

  const avaliacao = (mudanca) => ({
    id_agendamento: -1, cliente: { id_cliente: 1, primeiro_nome: 'Ana' }, profissional, servico,
    nota: 5, data_avaliacao: data, ...mudanca,
  });
  await aceita(avaliacoes, 'avaliação correta, só com os campos obrigatórios', avaliacao({}));
  await recusa(avaliacoes, 'avaliação com nota 6', avaliacao({ nota: 6 }), DOC_INVALIDO);
  await recusa(avaliacoes, 'avaliação sem profissional', avaliacao({ profissional: undefined }), DOC_INVALIDO);
  await recusa(avaliacoes, 'critério com valor 0', avaliacao({ criterios: { higiene: 0 } }), DOC_INVALIDO);
  await recusa(avaliacoes, 'resposta sem data', avaliacao({ resposta: { texto: 'Obrigado!' } }), DOC_INVALIDO);
  const existente = await avaliacoes.findOne();
  if (existente) {
    await recusa(avaliacoes, 'segunda avaliação do mesmo atendimento',
      avaliacao({ id_agendamento: existente.id_agendamento }), CHAVE_DUPLICADA);
  }

  const pagamento = { forma: 'pix', valor_pago: valor, desconto: Decimal128.fromString('0'), parcelas: 1, data_hora: data };
  const cliente = (mudancaAtendimento, nome = 'Teste') => ({
    _id: -1, nome, compras: [], sincronizado_em: data,
    atendimentos: [{
      id_agendamento: -1, data_hora: data, status: 'concluido', valor, servico, profissional, ...mudancaAtendimento,
    }],
  });
  await aceita(historico, 'cliente correto, com atendimento pago', cliente({ pagamento }));
  await recusa(historico, 'nome do cliente só com espaços (APD3)', cliente({}, '   '), DOC_INVALIDO);
  await recusa(historico, 'status fora da lista (APD1)', cliente({ status: 'faltou' }), DOC_INVALIDO);
  await recusa(historico, 'atendimento concluído sem valor (APD3)', cliente({ valor: undefined }), DOC_INVALIDO);
  await recusa(historico, 'pagamento de atendimento não concluído (APD2)', cliente({ status: 'agendado', pagamento }), DOC_INVALIDO);
  await recusa(historico, 'pix parcelado (APD1)', cliente({ pagamento: { ...pagamento, parcelas: 3 } }), DOC_INVALIDO);
  const comAtendimento = await historico.findOne({ 'atendimentos.0': { $exists: true } });
  if (comAtendimento) {
    await recusa(historico, 'mesmo agendamento em dois clientes',
      cliente({ id_agendamento: comAtendimento.atendimentos[0].id_agendamento }), CHAVE_DUPLICADA);
  }
}

// ---------------------------------------------------------------------
// 4) Uso dos índices
// ---------------------------------------------------------------------
async function conferirIndice(descricao, cursor, indice) {
  const plano = JSON.stringify((await cursor.explain('queryPlanner')).queryPlanner.winningPlan);
  conferir(descricao, plano.includes(`"indexName":"${indice}"`), indice);
}

async function conferirIndices(historico, avaliacoes) {
  console.log('\n4) Consultas que precisam usar índice');
  await conferirIndice('cliente pelo nome', historico.find({ nome: 'Ana Souza' }), 'ix_historico_nome');
  await conferirIndice('histórico pelo agendamento',
    historico.find({ 'atendimentos.id_agendamento': 12 }), 'uq_historico_agendamento');
  await conferirIndice('clientes atendidos por um profissional',
    historico.find({ 'atendimentos.profissional.id_profissional': 1 }), 'ix_historico_profissional_data');
  await conferirIndice('avaliações de um profissional, da mais nova para a mais antiga',
    avaliacoes.find({ 'profissional.id_profissional': 1 }).sort({ data_avaliacao: -1 }), 'ix_avaliacao_profissional_data');
  await conferirIndice('avaliações de um cliente', avaliacoes.find({ 'cliente.id_cliente': 1 }), 'ix_avaliacao_cliente');
  await conferirIndice('avaliações com uma tag', avaliacoes.find({ tags: 'atraso' }), 'ix_avaliacao_tags');
  await conferirIndice('avaliações por palavra no comentário',
    avaliacoes.find({ $text: { $search: 'ressecado' } }), 'tx_avaliacao_comentario');
}

async function main() {
  const db = await conectar();
  const { version } = await db.command({ buildInfo: 1 });
  console.log(`MongoDB ${version}, banco ${db.databaseName}`);
  const historico = db.collection(COLECOES.historico);
  const avaliacoes = db.collection(COLECOES.avaliacoes);

  await conferirCopia(historico);
  await conferirReferencias(historico, avaliacoes);
  // ignoreUndefined: nos testes, campo undefined sai do documento (o padrão
  // do driver seria gravar null, que é outro caso).
  const semUndefined = { ignoreUndefined: true };
  await conferirRegras(db.collection(COLECOES.historico, semUndefined), db.collection(COLECOES.avaliacoes, semUndefined));
  await conferirIndices(historico, avaliacoes);

  console.log(`\n${total - falhas} de ${total} verificações passaram.`);
  if (falhas > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error('ERRO:', err.message);
    process.exitCode = 1;
  })
  .finally(() => Promise.all([desconectar(), pool.end()]));
