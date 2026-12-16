// =====================================================================
// 06_crud_avaliacoes.js
// Projeto Integrador de Banco de Dados II (APD4) - IFRJ Campus Niterói
//
// Operações de inserção, consulta, atualização e exclusão na coleção
// avaliacoes, seguindo o uso no salão: o cliente avalia o atendimento, a
// equipe acompanha as notas, o gerente responde às reclamações e retira
// o que for indevido. Executar DEPOIS dos scripts 01, 02 e 03.
//
// O CRUD é feito em avaliacoes porque historico_clientes é cópia da base
// relacional: o que fosse alterado nela seria desfeito pela carga 02.
//
// A demonstração completa termina com a base igual à do início: a
// avaliação incluída é apagada e a resposta dada é retirada.
//
// Uso (a partir de backend/):
//   npm run nosql:crud                  as 4 etapas, em ordem
//   npm run nosql:crud -- inserir       uma etapa só, para conferir o
//   npm run nosql:crud -- consultar     resultado no Atlas antes de
//   npm run nosql:crud -- atualizar     passar para a próxima
//   npm run nosql:crud -- excluir
// =====================================================================
const { isDeepStrictEqual } = require('util');
const { conectar, desconectar, COLECOES } = require('../../backend/mongo');

// Agendamentos usados na demonstração (dados fictícios da APD1).
const SEM_AVALIACAO = 6; //      concluído e ainda não avaliado
const OUTRO_SEM_AVALIACAO = 17; // idem, usado no teste da nota inválida
const CANCELADO = 27; //         não pode ser avaliado
const RECLAMACAO = 19; //        nota 1, ainda sem resposta do salão

// Códigos de erro do MongoDB.
const DOC_INVALIDO = 121; //     o documento não segue o $jsonSchema
const CHAVE_DUPLICADA = 11000; // o índice único recusou o valor
const MOTIVOS = {
  [DOC_INVALIDO]: 'fora das regras de validação da coleção',
  [CHAVE_DUPLICADA]: 'valor repetido no índice único',
};

// Preenchidas em main(), depois da conexão.
let avaliacoes;
let historico;
let satisfacao;

// =====================================================================
// OPERAÇÕES
// =====================================================================

// ---------------------------------------------------------------------
// INSERÇÃO
// Recebe o que o cliente informou e o número do agendamento. Cliente,
// profissional e serviço são buscados em historico_clientes. O MongoDB
// não tem chave estrangeira: é esta busca que impede avaliar atendimento
// que não existe ou que não foi concluído.
// ---------------------------------------------------------------------
async function incluirAvaliacao({ id_agendamento, nota, criterios, comentario, tags }) {
  const cliente = await historico.findOne(
    { 'atendimentos.id_agendamento': id_agendamento },
    // $elemMatch traz só o atendimento procurado, não a lista inteira.
    { projection: { nome: 1, atendimentos: { $elemMatch: { id_agendamento } } } }
  );
  if (!cliente) throw new Error(`O agendamento ${id_agendamento} não existe.`);

  const [atendimento] = cliente.atendimentos;
  if (atendimento.status !== 'concluido') {
    throw new Error(`O agendamento ${id_agendamento} está ${atendimento.status}; só o concluído pode ser avaliado.`);
  }

  const doc = {
    id_agendamento,
    cliente: { id_cliente: cliente._id, primeiro_nome: cliente.nome.trim().split(/\s+/)[0] },
    profissional: atendimento.profissional,
    servico: atendimento.servico,
    nota,
    data_avaliacao: new Date(),
  };
  // Campos opcionais: só existem no documento quando foram informados.
  if (criterios) doc.criterios = criterios;
  if (comentario) doc.comentario = comentario;
  if (tags) doc.tags = tags;

  const { insertedId } = await avaliacoes.insertOne(doc);
  return insertedId;
}

// ---------------------------------------------------------------------
// CONSULTAS
// ---------------------------------------------------------------------
const buscarPorAgendamento = (id_agendamento) => avaliacoes.findOne({ id_agendamento });

// Da mais nova para a mais antiga.
const buscarPorProfissional = (id_profissional) =>
  avaliacoes.find({ 'profissional.id_profissional': id_profissional }).sort({ data_avaliacao: -1 }).toArray();

// tags é uma lista; o filtro encontra o documento que tem a tag dentro dela.
const buscarPorTag = (tag) => avaliacoes.find({ tags: tag }).sort({ data_avaliacao: -1 }).toArray();

// Busca textual em português: "ressecado" também encontra "ressecou".
const buscarNoComentario = (palavra) => avaliacoes.find({ $text: { $search: palavra } }).toArray();

// Reclamações que o gerente ainda não respondeu.
const buscarReclamacoesSemResposta = () =>
  avaliacoes.find({ nota: { $lte: 2 }, resposta: { $exists: false } }).sort({ data_avaliacao: 1 }).toArray();

const menoresMedias = (limite) =>
  satisfacao.find().sort({ nota_media: 1, id_profissional: 1 }).limit(limite).toArray();

// Atendimentos concluídos que ainda não foram avaliados, para a recepção
// saber a quem pedir a avaliação. O $lookup junta as duas coleções.
const buscarAtendimentosSemAvaliacao = () =>
  historico.aggregate([
    { $unwind: '$atendimentos' }, // um documento por atendimento
    { $match: { 'atendimentos.status': 'concluido' } },
    {
      $lookup: {
        from: COLECOES.avaliacoes,
        localField: 'atendimentos.id_agendamento',
        foreignField: 'id_agendamento',
        as: 'avaliacao',
      },
    },
    { $match: { avaliacao: { $size: 0 } } },
    {
      $project: {
        _id: 0,
        id_agendamento: '$atendimentos.id_agendamento',
        cliente: '$nome',
        servico: '$atendimentos.servico.nome',
        profissional: '$atendimentos.profissional.nome',
      },
    },
    { $sort: { id_agendamento: 1 } },
  ]).toArray();

// ---------------------------------------------------------------------
// ATUALIZAÇÃO
// ---------------------------------------------------------------------

// O cliente muda de opinião. $set troca só os campos citados, inclusive
// dentro de um objeto ("criterios.conforto"); $addToSet acrescenta a tag
// à lista sem repetir a que já existe.
const corrigirAvaliacao = (id_agendamento, campos, novaTag) =>
  avaliacoes.updateOne({ id_agendamento }, { $set: campos, $addToSet: { tags: novaTag } });

// O gerente responde. O filtro exige que ainda não haja resposta, para uma
// segunda resposta não apagar a primeira.
const responderAvaliacao = (id_agendamento, texto) =>
  avaliacoes.updateOne(
    { id_agendamento, resposta: { $exists: false } },
    { $set: { resposta: { texto, data: new Date() } } }
  );

// ---------------------------------------------------------------------
// EXCLUSÃO
// No controle de acesso da APD4, só perfil_gerente exclui avaliação.
// ---------------------------------------------------------------------

// Retira só um campo do documento.
const retirarResposta = (id_agendamento) =>
  avaliacoes.updateOne({ id_agendamento, resposta: { $exists: true } }, { $unset: { resposta: '' } });

// Apaga o documento inteiro.
const excluirAvaliacao = (id_agendamento) => avaliacoes.deleteOne({ id_agendamento });

// =====================================================================
// DEMONSTRAÇÃO
// =====================================================================
let total = 0;
let falhas = 0;

function titulo(texto) {
  console.log(`\n${'='.repeat(70)}\n${texto}\n${'='.repeat(70)}`);
}

function operacao(id, descricao) {
  console.log(`\n[${id}] ${descricao}`);
}

function conferir(ok, detalhe) {
  total += 1;
  if (!ok) falhas += 1;
  console.log(`  ${ok ? 'OK    ' : 'FALHOU'} ${detalhe}`);
}

// O _id vira texto só para caber em uma linha; no banco ele é ObjectId.
const mostrar = (doc) => console.dir(doc && { ...doc, _id: String(doc._id) }, { depth: null });

// Lista em tabela, só com as colunas que cabem na tela.
function listar(docs) {
  console.table(docs.map((a) => ({
    agendamento: a.id_agendamento,
    data: a.data_avaliacao.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
    profissional: a.profissional.nome,
    nota: a.nota,
    comentario: a.comentario || '',
  })));
}

// Executa algo que precisa ser recusado e confere o motivo. "esperado" é o
// código do MongoDB ou um trecho da mensagem, quando quem recusa é este script.
async function recusa(acao, esperado) {
  try {
    await acao();
  } catch (err) {
    const confere = typeof esperado === 'number' ? err.code === esperado : err.message.includes(esperado);
    if (!confere) throw err;
    conferir(true, `recusado: ${err.code ? `${MOTIVOS[err.code]} (código ${err.code})` : err.message}`);
    return;
  }
  conferir(false, 'foi aceito, mas devia ser recusado');
}

async function demonstrarInsercao() {
  titulo('1) INSERÇÃO');
  if (await buscarPorAgendamento(SEM_AVALIACAO)) {
    throw new Error(`O agendamento ${SEM_AVALIACAO} já tem avaliação. Para recomeçar: npm run nosql:crud -- excluir`);
  }
  const antes = await avaliacoes.countDocuments();

  operacao('INS-01', `Cliente avalia o atendimento ${SEM_AVALIACAO}`);
  await incluirAvaliacao({
    id_agendamento: SEM_AVALIACAO,
    nota: 4,
    criterios: { conforto: 3, higiene: 5 },
    comentario: 'Foi rápido e estava tudo limpo, mas ardeu um pouco.',
    tags: ['rapidez', 'higiene'],
  });
  mostrar(await buscarPorAgendamento(SEM_AVALIACAO));
  const depois = await avaliacoes.countDocuments();
  conferir(depois === antes + 1, `avaliacoes passou de ${antes} para ${depois} documentos`);

  operacao('INS-02', 'Segunda avaliação do mesmo atendimento');
  await recusa(() => incluirAvaliacao({ id_agendamento: SEM_AVALIACAO, nota: 1 }), CHAVE_DUPLICADA);

  operacao('INS-03', 'Nota 6, fora da escala de 1 a 5');
  await recusa(() => incluirAvaliacao({ id_agendamento: OUTRO_SEM_AVALIACAO, nota: 6 }), DOC_INVALIDO);

  operacao('INS-04', 'Avaliação de atendimento cancelado');
  await recusa(() => incluirAvaliacao({ id_agendamento: CANCELADO, nota: 5 }), 'está cancelado');
}

async function demonstrarConsultas() {
  titulo('2) CONSULTA E BUSCA');

  operacao('CON-01', `Avaliação do atendimento ${RECLAMACAO}`);
  const uma = await buscarPorAgendamento(RECLAMACAO);
  mostrar(uma);
  conferir(uma !== null, uma ? 'documento encontrado' : 'documento não encontrado');

  operacao('CON-02', 'Avaliações da profissional 1, da mais nova para a mais antiga');
  const doProfissional = await buscarPorProfissional(1);
  listar(doProfissional);
  conferir(doProfissional.length > 0, `${doProfissional.length} encontradas`);

  operacao('CON-03', 'Avaliações com a tag "durabilidade"');
  const comTag = await buscarPorTag('durabilidade');
  listar(comTag);
  conferir(comTag.length > 0, `${comTag.length} encontradas`);

  operacao('CON-04', 'Comentários com a palavra "ressecado" e suas variações');
  const comPalavra = await buscarNoComentario('ressecado');
  listar(comPalavra);
  conferir(comPalavra.length > 0, `${comPalavra.length} encontradas`);

  operacao('CON-05', 'Notas 1 e 2 ainda sem resposta do salão');
  const semResposta = await buscarReclamacoesSemResposta();
  listar(semResposta);
  conferir(semResposta.some((a) => a.id_agendamento === RECLAMACAO), `${semResposta.length} aguardando resposta`);

  operacao('CON-06', 'Os 5 profissionais com menor nota média (view)');
  const medias = await menoresMedias(5);
  console.table(medias, ['profissional', 'avaliacoes', 'nota_media', 'notas_baixas', 'respondidas']);
  conferir(medias.length === 5, `${medias.length} profissionais listados`);

  operacao('CON-07', 'Atendimentos concluídos ainda sem avaliação (duas coleções)');
  const pendentes = await buscarAtendimentosSemAvaliacao();
  console.table(pendentes);
  conferir(pendentes.length > 0, `${pendentes.length} atendimentos sem avaliação`);
}

async function demonstrarAtualizacao() {
  titulo('3) ATUALIZAÇÃO');
  const original = await buscarPorAgendamento(SEM_AVALIACAO);
  const reclamacao = await buscarPorAgendamento(RECLAMACAO);
  if (!original) throw new Error('Falta a avaliação da etapa 1. Execute antes: npm run nosql:crud -- inserir');
  if (!reclamacao) throw new Error(`Falta a avaliação do agendamento ${RECLAMACAO}. Execute antes: npm run nosql:avaliacoes`);
  if (reclamacao.resposta) {
    throw new Error(`A avaliação ${RECLAMACAO} já foi respondida. Para recomeçar: npm run nosql:crud -- excluir`);
  }

  operacao('ATU-01', `Cliente corrige a avaliação do atendimento ${SEM_AVALIACAO}`);
  console.log('Antes:');
  mostrar(original);
  const comentario = 'Foi rápido, estava tudo limpo e a ardência passou no mesmo dia.';
  await corrigirAvaliacao(SEM_AVALIACAO, { nota: 5, 'criterios.conforto': 4, comentario }, 'resultado');
  const corrigida = await buscarPorAgendamento(SEM_AVALIACAO);
  console.log('Depois:');
  mostrar(corrigida);
  const esperada = {
    ...original,
    nota: 5,
    criterios: { ...original.criterios, conforto: 4 },
    comentario,
    tags: [...original.tags, 'resultado'],
  };
  conferir(isDeepStrictEqual(corrigida, esperada),
    'nota, conforto, comentário e tags mudaram; os outros campos ficaram iguais');

  operacao('ATU-02', `Gerente responde à reclamação do atendimento ${RECLAMACAO}`);
  const { id_profissional } = reclamacao.profissional;
  const antes = await satisfacao.findOne({ id_profissional });
  await responderAvaliacao(RECLAMACAO, 'Sentimos muito pelo resultado. A correção da cor e a hidratação ficam por nossa conta.');
  const depois = await satisfacao.findOne({ id_profissional });
  const respondida = await buscarPorAgendamento(RECLAMACAO);
  console.log('Antes: sem o campo resposta. Depois:');
  mostrar(respondida);
  conferir(Boolean(respondida.resposta), 'resposta gravada');
  conferir(depois.respondidas === antes.respondidas + 1,
    `na view, respondidas de ${depois.profissional} passou de ${antes.respondidas} para ${depois.respondidas}`);

  operacao('ATU-03', 'Segunda resposta para a mesma avaliação');
  const segunda = await responderAvaliacao(RECLAMACAO, 'Outra resposta.');
  conferir(segunda.matchedCount === 0, `${segunda.modifiedCount} documentos alterados: a primeira resposta foi mantida`);

  operacao('ATU-04', 'Trocar a nota por 0, fora da escala de 1 a 5');
  await recusa(() => avaliacoes.updateOne({ id_agendamento: SEM_AVALIACAO }, { $set: { nota: 0 } }), DOC_INVALIDO);
}

async function demonstrarExclusao() {
  titulo('4) EXCLUSÃO');

  operacao('EXC-01', `Gerente retira a resposta dada ao atendimento ${RECLAMACAO}`);
  const retirada = await retirarResposta(RECLAMACAO);
  conferir(retirada.modifiedCount === 1,
    retirada.modifiedCount === 1 ? 'campo resposta retirado; a avaliação continua na base' : 'não havia resposta para retirar');

  operacao('EXC-02', `Gerente exclui a avaliação do atendimento ${SEM_AVALIACAO}`);
  const antes = await avaliacoes.countDocuments();
  const { deletedCount } = await excluirAvaliacao(SEM_AVALIACAO);
  const depois = await avaliacoes.countDocuments();
  conferir(deletedCount === 1,
    deletedCount === 1 ? `avaliacoes passou de ${antes} para ${depois} documentos` : 'não havia avaliação para excluir');

  operacao('EXC-03', 'Procurar a avaliação excluída');
  const sobrou = await buscarPorAgendamento(SEM_AVALIACAO);
  conferir(sobrou === null, sobrou ? 'ainda está na base' : 'não existe mais na base');
}

// ---------------------------------------------------------------------
const ETAPAS = {
  inserir: demonstrarInsercao,
  consultar: demonstrarConsultas,
  atualizar: demonstrarAtualizacao,
  excluir: demonstrarExclusao,
};

async function main() {
  const escolhida = process.argv[2];
  if (escolhida && !Object.hasOwn(ETAPAS, escolhida)) {
    throw new Error(`Etapa "${escolhida}" não existe. Use: ${Object.keys(ETAPAS).join(', ')}.`);
  }

  const db = await conectar();
  avaliacoes = db.collection(COLECOES.avaliacoes);
  historico = db.collection(COLECOES.historico);
  satisfacao = db.collection(COLECOES.satisfacao);
  const { version } = await db.command({ buildInfo: 1 });
  console.log(`MongoDB ${version}, banco ${db.databaseName}, coleção ${COLECOES.avaliacoes}`);

  const etapas = escolhida ? [ETAPAS[escolhida]] : Object.values(ETAPAS);
  for (const etapa of etapas) await etapa();

  console.log(`\n${total - falhas} de ${total} conferências passaram.`);
  if (falhas > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error('ERRO:', err.message);
    process.exitCode = 1;
  })
  .finally(desconectar);
