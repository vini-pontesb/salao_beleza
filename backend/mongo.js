// =====================================================================
// mongo.js — Conexão com o MongoDB (Atlas) via driver oficial do Node.
// A URI de conexão vem do .env (nunca versionada). É o equivalente, para
// a base NoSQL, do que o db.js faz para o PostgreSQL.
// =====================================================================
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const { MongoClient, Decimal128 } = require('mongodb');

const URI = process.env.MONGODB_URI;
const NOME_BANCO = process.env.MONGODB_DB || 'salao_beleza';

// Nomes das coleções e da view em um lugar só, para nenhum script errar a grafia.
const COLECOES = {
  historico: 'historico_clientes',
  avaliacoes: 'avaliacoes',
  satisfacao: 'vw_satisfacao_profissionais', // view, somente leitura
};

let cliente;

// Abre a conexão na primeira chamada e reaproveita nas seguintes.
async function conectar() {
  if (!URI) {
    throw new Error('MONGODB_URI não definida. Copie backend/.env.example para backend/.env e preencha.');
  }
  if (!cliente) {
    cliente = new MongoClient(URI, { serverSelectionTimeoutMS: 10000 });
    await cliente.connect();
  }
  return cliente.db(NOME_BANCO);
}

// Abre uma conexão separada, no mesmo servidor, com outro usuário do banco
// da aplicação. Usada no teste dos perfis de acesso.
function abrirComo(usuario, senha) {
  return new MongoClient(URI, {
    auth: { username: usuario, password: senha }, authSource: NOME_BANCO, serverSelectionTimeoutMS: 10000,
  }).connect();
}

async function desconectar() {
  if (cliente) await cliente.close();
  cliente = undefined;
}

module.exports = { conectar, desconectar, abrirComo, COLECOES, NOME_BANCO, Decimal128 };
