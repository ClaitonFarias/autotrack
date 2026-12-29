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
