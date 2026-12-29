// Documento: { valor, atualizadoEm }. Estado: { [chave]: documento }.

const SEM_DATA = 0;

const valorVazio = (valor) => {
  if (valor === null || valor === undefined || valor === "") return true;
  if (Array.isArray(valor)) return valor.length === 0;
  if (typeof valor === "object") return Object.keys(valor).length === 0;
  return false;
};

const documentoComDados = (documento) => !valorVazio(documento?.valor);

const apenasComDados = (estado) =>
  Object.fromEntries(Object.entries(estado).filter(([, documento]) => documentoComDados(documento)));

const dataDe = (documento) => documento?.atualizadoEm ?? SEM_DATA;

const mesmoValor = (a, b) => JSON.stringify(a?.valor) === JSON.stringify(b?.valor);

export const migrarPrimeiroLogin = (local, nuvem) => {
  const dadosLocais = apenasComDados(local);
  const dadosDaNuvem = apenasComDados(nuvem);

  if (Object.keys(dadosDaNuvem).length === 0) {
    return { paraNuvem: dadosLocais, paraLocal: {}, localPreservado: {} };
  }

  const localPreservado = Object.fromEntries(
    Object.entries(dadosLocais).filter(([chave]) => chave in dadosDaNuvem)
  );
  return { paraNuvem: {}, paraLocal: dadosDaNuvem, localPreservado };
};

export const mesclarPorAtualizadoEm = (local, nuvem) => {
  const paraNuvem = {};
  const paraLocal = {};

  for (const chave of new Set([...Object.keys(local), ...Object.keys(nuvem)])) {
    const documentoLocal = local[chave];
    const documentoNuvem = nuvem[chave];

    if (!documentoNuvem) paraNuvem[chave] = documentoLocal;
    else if (!documentoLocal) paraLocal[chave] = documentoNuvem;
    else if (dataDe(documentoLocal) > dataDe(documentoNuvem)) paraNuvem[chave] = documentoLocal;
    else if (!mesmoValor(documentoLocal, documentoNuvem) || dataDe(documentoLocal) < dataDe(documentoNuvem)) {
      paraLocal[chave] = documentoNuvem;
    }
  }

  return { paraNuvem, paraLocal };
};

const MENSAGEM_LOGIN_PADRAO = "Não foi possível entrar. Tente novamente.";
const MENSAGEM_CREDENCIAL_INVALIDA = "E-mail ou senha incorretos.";

const MENSAGENS_LOGIN = {
  "auth/invalid-credential": MENSAGEM_CREDENCIAL_INVALIDA,
  "auth/wrong-password": MENSAGEM_CREDENCIAL_INVALIDA,
  "auth/user-not-found": MENSAGEM_CREDENCIAL_INVALIDA,
  "auth/invalid-email": "E-mail inválido.",
  "auth/user-disabled": "Conta desativada.",
  "auth/too-many-requests": "Muitas tentativas. Tente mais tarde.",
  "auth/network-request-failed": "Sem conexão. Tente novamente.",
};

export const mensagemErroLogin = (codigo) => MENSAGENS_LOGIN[codigo] ?? MENSAGEM_LOGIN_PADRAO;

export const ESTADO = { LOCAL: "local", SINCRONIZANDO: "sincronizando", SINCRONIZADO: "sincronizado", OFFLINE: "offline", ERRO: "erro" };

// Snapshot só do cache não prova falta de rede: com rede, o servidor ainda vai confirmar
export const estadoSemConfirmacaoDoServidor = (online) => (online ? ESTADO.SINCRONIZANDO : ESTADO.OFFLINE);

export const estadoAoReavaliarRede = (atual, online) =>
  atual === ESTADO.OFFLINE && online ? ESTADO.SINCRONIZANDO : atual;

// Offline só com evidência de rede: sem rede ou "unavailable" do Firestore; outros erros são erro de verdade
export const estadoAoFalharListener = (codigo, online) =>
  !online || codigo === "unavailable" ? ESTADO.OFFLINE : ESTADO.ERRO;
