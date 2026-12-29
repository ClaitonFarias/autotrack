import { useState, useEffect, useCallback } from "react";
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from "firebase/auth";
import { collection, doc, setDoc, onSnapshot } from "firebase/firestore";
import { auth, db } from "./firebase.js";
import { migrarPrimeiroLogin, mesclarPorAtualizadoEm, mensagemErroLogin, estadoSemConfirmacaoDoServidor, estadoAoReavaliarRede, estadoAoFalharListener, ESTADO } from "./sincronizacao.js";

export { ESTADO };

const EVENTO_LOCAL_ALTERADO = "autotrack:local-alterado";
const SUFIXO_ATUALIZADO_EM = ":atualizadoEm";
const CHAVE_UID_SINCRONIZADO = "autotrack:uidSincronizado";
const CHAVE_LOCAL_ANTES_DA_MIGRACAO = "autotrack:localAntesDaMigracao";

const chavesEmUso = new Set();
let uidAtual = null;
let aoMudarEstado = () => {};
let aoMudarDiagnostico = () => {};

const registrarDiagnostico = (parcial) => aoMudarDiagnostico((atual) => ({ ...atual, ...parcial }));

const lerValorLocal = (chave) => {
  try {
    const texto = localStorage.getItem(chave);
    return texto ? JSON.parse(texto) : undefined;
  } catch {
    return undefined;
  }
};

const gravarLocal = (chave, valor, atualizadoEm) => {
  localStorage.setItem(chave, JSON.stringify(valor));
  localStorage.setItem(chave + SUFIXO_ATUALIZADO_EM, String(atualizadoEm));
};

const lerDocumentoLocal = (chave) => {
  const valor = lerValorLocal(chave);
  if (valor === undefined) return undefined;
  return { valor, atualizadoEm: Number(localStorage.getItem(chave + SUFIXO_ATUALIZADO_EM)) || 0 };
};

const lerEstadoLocal = () =>
  Object.fromEntries(
    [...chavesEmUso].map((chave) => [chave, lerDocumentoLocal(chave)]).filter(([, documento]) => documento)
  );

const aplicarNoLocal = (documentos) => {
  const chaves = Object.keys(documentos);
  if (chaves.length === 0) return;
  for (const chave of chaves) gravarLocal(chave, documentos[chave].valor, documentos[chave].atualizadoEm);
  window.dispatchEvent(new CustomEvent(EVENTO_LOCAL_ALTERADO, { detail: chaves }));
};

const enviarParaNuvem = (chave, { valor, atualizadoEm }) => {
  // Firestore rejeita undefined; o ciclo JSON remove
  const documento = { valor: JSON.parse(JSON.stringify(valor ?? null)), atualizadoEm: atualizadoEm || Date.now() };
  setDoc(doc(db, "users", uidAtual, "autotrack", chave), documento).catch(() => aoMudarEstado(ESTADO.ERRO));
};

const enviarVarios = (documentos) =>
  Object.entries(documentos).forEach(([chave, documento]) => enviarParaNuvem(chave, documento));

const guardarLocalPreservado = (localPreservado) => {
  if (Object.keys(localPreservado).length === 0) return;
  localStorage.setItem(CHAVE_LOCAL_ANTES_DA_MIGRACAO, JSON.stringify(localPreservado));
};

const iniciarSincronizacao = (uid) => {
  let primeiraVez = localStorage.getItem(CHAVE_UID_SINCRONIZADO) !== uid;

  const aoReceberSnapshot = (snapshot) => {
    registrarDiagnostico({
      fromCache: snapshot.metadata.fromCache,
      pendentes: snapshot.metadata.hasPendingWrites,
      ultimoSnapshotEm: new Date().toLocaleTimeString("pt-BR"),
    });
    // Cache incompleto parece "nuvem vazia": decidir mescla com ele sobrescreveria a nuvem
    if (snapshot.metadata.fromCache) return aoMudarEstado(estadoSemConfirmacaoDoServidor(navigator.onLine));

    const nuvem = Object.fromEntries(snapshot.docs.map((d) => [d.id, d.data()]));
    const local = lerEstadoLocal();
    const plano = primeiraVez ? migrarPrimeiroLogin(local, nuvem) : mesclarPorAtualizadoEm(local, nuvem);

    guardarLocalPreservado(plano.localPreservado ?? {});
    aplicarNoLocal(plano.paraLocal);
    enviarVarios(plano.paraNuvem);
    localStorage.setItem(CHAVE_UID_SINCRONIZADO, uid);
    primeiraVez = false;
    aoMudarEstado(ESTADO.SINCRONIZADO);
  };

  // Sem includeMetadataChanges, o SDK não emite evento quando só fromCache passa de true para false
  return onSnapshot(
    collection(db, "users", uid, "autotrack"),
    { includeMetadataChanges: true },
    aoReceberSnapshot,
    (erro) => {
      registrarDiagnostico({ erro: `${erro.code}: ${erro.message}` });
      aoMudarEstado(estadoAoFalharListener(erro.code, navigator.onLine));
    }
  );
};

export const useStorage = (key, initial) => {
  chavesEmUso.add(key);
  const carregar = () => {
    const valor = lerValorLocal(key);
    return valor === undefined ? initial : valor;
  };
  const [val, setVal] = useState(carregar);

  useEffect(() => {
    const aoAlterarLocal = (e) => e.detail.includes(key) && setVal(carregar());
    window.addEventListener(EVENTO_LOCAL_ALTERADO, aoAlterarLocal);
    return () => window.removeEventListener(EVENTO_LOCAL_ALTERADO, aoAlterarLocal);
  }, [key]);

  const set = useCallback((v) => {
    const next = typeof v === "function" ? v(val) : v;
    const atualizadoEm = Date.now();
    setVal(next);
    gravarLocal(key, next, atualizadoEm);
    if (uidAtual) enviarParaNuvem(key, { valor: next, atualizadoEm });
  }, [key, val]);
  return [val, set];
};

export const useConta = () => {
  const [usuario, setUsuario] = useState(null);
  const [estado, setEstado] = useState(ESTADO.LOCAL);
  const [diagnostico, setDiagnostico] = useState({ build: __BUILD_COMMIT__ });

  useEffect(() => {
    aoMudarEstado = setEstado;
    aoMudarDiagnostico = setDiagnostico;
    let encerrarSincronizacao = () => {};
    const encerrarAuth = onAuthStateChanged(auth, (user) => {
      encerrarSincronizacao();
      encerrarSincronizacao = () => {};
      uidAtual = user?.uid ?? null;
      setUsuario(user ? { email: user.email } : null);
      if (!user) return setEstado(ESTADO.LOCAL);
      setEstado(ESTADO.SINCRONIZANDO);
      encerrarSincronizacao = iniciarSincronizacao(user.uid);
    });
    const aoPerderRede = () => uidAtual && setEstado(ESTADO.OFFLINE);
    // iOS standalone pode reabrir com estado velho: reavalia ao voltar rede/foco
    const aoReavaliarRede = () => uidAtual && setEstado((atual) => estadoAoReavaliarRede(atual, navigator.onLine));
    window.addEventListener("offline", aoPerderRede);
    window.addEventListener("online", aoReavaliarRede);
    document.addEventListener("visibilitychange", aoReavaliarRede);
    return () => {
      window.removeEventListener("offline", aoPerderRede);
      window.removeEventListener("online", aoReavaliarRede);
      document.removeEventListener("visibilitychange", aoReavaliarRede);
      encerrarSincronizacao();
      encerrarAuth();
    };
  }, []);

  const entrar = async (email, senha) => {
    try {
      await signInWithEmailAndPassword(auth, email, senha);
    } catch (erro) {
      throw new Error(mensagemErroLogin(erro.code));
    }
  };

  return { usuario, estado, diagnostico, entrar, sair: () => signOut(auth) };
};
