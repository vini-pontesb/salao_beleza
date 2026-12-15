// =====================================================================
// 05_perfis_de_acesso.js
// Projeto Integrador de Banco de Dados II (APD4) - IFRJ Campus Niterói
//
// Leva para o MongoDB os perfis da APD3, com a mesma regra: privilégio
// mínimo, dado ao perfil e nunca direto ao usuário. Também testa cada
// perfil com login de verdade.
//
// ONDE RODA: só em MongoDB instalado por conta própria (local), com uma
// conta administradora. O Atlas não aceita criação de perfil por comando;
// lá os mesmos perfis são cadastrados na tela (passo a passo no README).
//
// As contas de teste usam senha aleatória, que não é exibida nem gravada,
// e são apagadas no fim.
//
// Uso (a partir de backend/):  npm run nosql:perfis
// =====================================================================
const { randomBytes } = require('crypto');
const { conectar, desconectar, abrirComo, COLECOES, NOME_BANCO } = require('../../backend/mongo');

const { historico, avaliacoes, satisfacao } = COLECOES;

// Perfil -> o que pode fazer em cada coleção. O que não está aqui é negado.
// Sem equivalente no MongoDB: perfil_profissional (dependeria de filtro
// por linha, o RLS) e perfil_auditoria (a trilha fica na base relacional).
//
// Ninguém grava em historico_clientes: ela é cópia da base relacional, e
// só a conta da carga (readWrite + dbAdmin) escreve nela.
const PERFIS = {
  perfil_gerente: {
    [historico]: ['find'],
    [avaliacoes]: ['find', 'insert', 'update', 'remove'],
    [satisfacao]: ['find'],
  },
  perfil_recepcao: {
    [historico]: ['find'],
    [avaliacoes]: ['find', 'insert', 'update'], // não exclui nada
  },
  perfil_relatorios: {
    [satisfacao]: ['find'], // só o agregado, sem dado de cliente
  },
  perfil_backup: {
    [historico]: ['find'],
    [avaliacoes]: ['find'],
  },
};

async function criarPerfis(db) {
  for (const [perfil, acessos] of Object.entries(PERFIS)) {
    const privileges = Object.entries(acessos).map(([collection, actions]) => ({
      resource: { db: NOME_BANCO, collection }, actions,
    }));
    const existe = (await db.command({ rolesInfo: perfil })).roles.length > 0;
    await db.command({ [existe ? 'updateRole' : 'createRole']: perfil, privileges, roles: [] });
    console.log(`${perfil}: ${existe ? 'atualizado' : 'criado'}`);
    for (const [colecao, acoes] of Object.entries(acessos)) console.log(`  ${colecao}: ${acoes.join(', ')}`);
  }
}

// Uma tentativa por ação e coleção. Os filtros não encontram documento
// nenhum e o insert vai sem campos obrigatórios: com permissão, a
// operação roda (ou para na validação) sem alterar dados.
const TENTATIVAS = {
  find: (c) => c.findOne({}),
  insert: (c) => c.insertOne({ teste: true }),
  update: (c) => c.updateOne({ _id: -1 }, { $set: { teste: true } }),
  remove: (c) => c.deleteOne({ _id: -1 }),
};
const SEM_PERMISSAO = 13;
const DOC_INVALIDO = 121;

async function permitido(colecao, acao) {
  try {
    await TENTATIVAS[acao](colecao);
    return true;
  } catch (err) {
    if (err.code === SEM_PERMISSAO) return false;
    if (err.code === DOC_INVALIDO) return true; // passou pela permissão
    throw err;
  }
}

async function testarPerfis(db) {
  console.log('\nTestes com login de cada perfil');
  let falhas = 0;
  let total = 0;
  for (const [perfil, acessos] of Object.entries(PERFIS)) {
    const usuario = `teste_${perfil}`;
    const senha = randomBytes(24).toString('base64url');
    await db.command({ createUser: usuario, pwd: senha, roles: [{ role: perfil, db: NOME_BANCO }] });
    const conexao = await abrirComo(usuario, senha);
    try {
      for (const colecao of [historico, avaliacoes, satisfacao]) {
        // Na view só faz sentido testar leitura: ela não aceita escrita.
        const acoes = colecao === satisfacao ? ['find'] : Object.keys(TENTATIVAS);
        for (const acao of acoes) {
          const esperado = (acessos[colecao] || []).includes(acao);
          const obtido = await permitido(conexao.db(NOME_BANCO).collection(colecao), acao);
          total += 1;
          if (obtido !== esperado) falhas += 1;
          console.log(`  ${obtido === esperado ? 'OK    ' : 'FALHOU'} ${perfil.padEnd(18)} ${acao.padEnd(6)} ${colecao.padEnd(28)} ${obtido ? 'permitido' : 'negado'}`);
        }
      }
    } finally {
      await conexao.close();
      await db.command({ dropUser: usuario });
    }
  }
  console.log(`\n${total - falhas} de ${total} casos passaram.`);
  if (falhas > 0) process.exitCode = 1;
}

async function main() {
  if (/\.mongodb\.net/.test(process.env.MONGODB_URI || '')) {
    throw new Error('O Atlas não aceita criação de perfil por comando. Cadastre na tela, como explica o README.');
  }
  const db = await conectar();
  await criarPerfis(db);
  await testarPerfis(db);
}

main()
  .catch((err) => {
    console.error('ERRO:', err.message);
    process.exitCode = 1;
  })
  .finally(desconectar);
