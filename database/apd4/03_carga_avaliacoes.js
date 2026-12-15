// =====================================================================
// 03_carga_avaliacoes.js
// Projeto Integrador de Banco de Dados II (APD4) - IFRJ Campus Niterói
//
// Carrega em avaliacoes as avaliações de teste (fictícias) do arquivo
// dados_avaliacoes.json. Executar DEPOIS de 02_carga_historico_clientes.
//
// O arquivo traz só o que o cliente informou e o id do agendamento. O
// cliente, o profissional e o serviço são buscados em historico_clientes.
// O MongoDB não tem chave estrangeira: é esta busca que garante que só
// atendimento existente e concluído receba avaliação.
//
// Pode ser executado de novo: devolve as avaliações do arquivo ao estado
// original e não mexe nas que foram incluídas depois.
//
// Uso (a partir de backend/):  npm run nosql:avaliacoes
// =====================================================================
const { conectar, desconectar, COLECOES } = require('../../backend/mongo');
const dados = require('./dados_avaliacoes.json');

function montarAvaliacao(origem, cliente, atendimento) {
  const doc = {
    id_agendamento: origem.id_agendamento,
    cliente: { id_cliente: cliente._id, primeiro_nome: cliente.nome.trim().split(/\s+/)[0] },
    profissional: atendimento.profissional,
    servico: atendimento.servico,
    nota: origem.nota,
    data_avaliacao: new Date(origem.data),
  };
  // Campos opcionais: só existem no documento quando foram informados.
  if (origem.criterios) doc.criterios = origem.criterios;
  if (origem.comentario) doc.comentario = origem.comentario;
  if (origem.tags) doc.tags = origem.tags;
  if (origem.resposta) {
    doc.resposta = { texto: origem.resposta.texto, data: new Date(origem.resposta.data) };
  }
  return doc;
}

async function main() {
  const db = await conectar();

  // Mapa id_agendamento -> cliente e atendimento, só dos concluídos.
  const concluidos = new Map();
  for await (const cliente of db.collection(COLECOES.historico).find({ 'atendimentos.status': 'concluido' })) {
    for (const atendimento of cliente.atendimentos) {
      if (atendimento.status === 'concluido') {
        concluidos.set(atendimento.id_agendamento, { cliente, atendimento });
      }
    }
  }
  if (concluidos.size === 0) {
    throw new Error('Nenhum atendimento concluído em historico_clientes. Execute antes o script 02.');
  }

  const operacoes = [];
  for (const origem of dados) {
    const achado = concluidos.get(origem.id_agendamento);
    if (!achado) {
      console.log(`  ignorada: o agendamento ${origem.id_agendamento} não existe ou não está concluído`);
      continue;
    }
    operacoes.push({
      replaceOne: {
        filter: { id_agendamento: origem.id_agendamento },
        replacement: montarAvaliacao(origem, achado.cliente, achado.atendimento),
        upsert: true,
      },
    });
  }
  if (operacoes.length === 0) throw new Error('Nenhuma avaliação do arquivo corresponde à base atual.');

  const r = await db.collection(COLECOES.avaliacoes).bulkWrite(operacoes);
  console.log(`avaliacoes: ${r.upsertedCount} inseridas, ${r.matchedCount} já existiam, de ${dados.length} no arquivo`);
}

main()
  .catch((err) => {
    console.error('ERRO:', err.message);
    process.exitCode = 1;
  })
  .finally(desconectar);
