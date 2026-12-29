import { test } from "node:test";
import assert from "node:assert/strict";
import { migrarPrimeiroLogin, mesclarPorAtualizadoEm, mensagemErroLogin, estadoSemConfirmacaoDoServidor, estadoAoReavaliarRede, estadoAoFalharListener, ESTADO } from "./sincronizacao.js";

const doc = (valor, atualizadoEm) => ({ valor, atualizadoEm });

test("migração: nuvem vazia e local com dados sobe o local", () => {
  const local = { abastecimentos: doc([{ id: 1 }], 100), percursos: doc([], 100) };
  const resultado = migrarPrimeiroLogin(local, {});
  assert.deepEqual(resultado.paraNuvem, { abastecimentos: doc([{ id: 1 }], 100) });
  assert.deepEqual(resultado.paraLocal, {});
});

test("migração: nuvem com dados vence e o local sobrescrito é preservado", () => {
  const local = { abastecimentos: doc([{ id: 1 }], 100), configuracoes: doc({ a: 1 }, 100) };
  const nuvem = { abastecimentos: doc([{ id: 2 }], 50) };
  const resultado = migrarPrimeiroLogin(local, nuvem);
  assert.deepEqual(resultado.paraLocal, { abastecimentos: doc([{ id: 2 }], 50) });
  assert.deepEqual(resultado.paraNuvem, {});
  assert.deepEqual(resultado.localPreservado, { abastecimentos: doc([{ id: 1 }], 100) });
});

test("migração: local vazio nunca sobrescreve a nuvem", () => {
  const local = { abastecimentos: doc([], 999), percursos: doc(null, 999) };
  const nuvem = { abastecimentos: doc([{ id: 2 }], 1) };
  const resultado = migrarPrimeiroLogin(local, nuvem);
  assert.deepEqual(resultado.paraNuvem, {});
  assert.deepEqual(resultado.paraLocal, { abastecimentos: doc([{ id: 2 }], 1) });
});

test("migração: nuvem e local vazios não geram gravações", () => {
  const resultado = migrarPrimeiroLogin({ abastecimentos: doc([], 1) }, {});
  assert.deepEqual(resultado, { paraNuvem: {}, paraLocal: {}, localPreservado: {} });
});

test("migração: nuvem só com valores vazios conta como vazia", () => {
  const local = { abastecimentos: doc([{ id: 1 }], 100) };
  const nuvem = { abastecimentos: doc([], 5) };
  const resultado = migrarPrimeiroLogin(local, nuvem);
  assert.deepEqual(resultado.paraNuvem, { abastecimentos: doc([{ id: 1 }], 100) });
});

test("mescla: documento local mais recente vai para a nuvem", () => {
  const resultado = mesclarPorAtualizadoEm({ k: doc([1], 200) }, { k: doc([2], 100) });
  assert.deepEqual(resultado.paraNuvem, { k: doc([1], 200) });
  assert.deepEqual(resultado.paraLocal, {});
});

test("mescla: documento da nuvem mais recente vai para o local", () => {
  const resultado = mesclarPorAtualizadoEm({ k: doc([1], 100) }, { k: doc([2], 200) });
  assert.deepEqual(resultado.paraLocal, { k: doc([2], 200) });
  assert.deepEqual(resultado.paraNuvem, {});
});

test("mescla: empate em atualizadoEm, nuvem vence", () => {
  const resultado = mesclarPorAtualizadoEm({ k: doc([1], 100) }, { k: doc([2], 100) });
  assert.deepEqual(resultado.paraLocal, { k: doc([2], 100) });
  assert.deepEqual(resultado.paraNuvem, {});
});

test("mescla: empate com valores iguais não gera gravação", () => {
  const resultado = mesclarPorAtualizadoEm({ k: doc([1], 100) }, { k: doc([1], 100) });
  assert.deepEqual(resultado, { paraNuvem: {}, paraLocal: {} });
});

test("mescla: chave existente só de um lado é copiada para o outro", () => {
  const resultado = mesclarPorAtualizadoEm({ a: doc([1], 10) }, { b: doc([2], 10) });
  assert.deepEqual(resultado.paraNuvem, { a: doc([1], 10) });
  assert.deepEqual(resultado.paraLocal, { b: doc([2], 10) });
});

test("mescla: local sem atualizadoEm perde para a nuvem", () => {
  const resultado = mesclarPorAtualizadoEm({ k: doc([1], undefined) }, { k: doc([2], 1) });
  assert.deepEqual(resultado.paraLocal, { k: doc([2], 1) });
});

test("mensagem de login: código conhecido e desconhecido", () => {
  assert.equal(mensagemErroLogin("auth/invalid-credential"), "E-mail ou senha incorretos.");
  assert.equal(mensagemErroLogin("auth/qualquer-outro"), "Não foi possível entrar. Tente novamente.");
});

test("estado sem confirmação do servidor: com rede aguarda, sem rede é offline", () => {
  assert.equal(estadoSemConfirmacaoDoServidor(true), ESTADO.SINCRONIZANDO);
  assert.equal(estadoSemConfirmacaoDoServidor(false), ESTADO.OFFLINE);
});

test("reavaliação: offline com rede vira sincronizando; demais estados ficam", () => {
  assert.equal(estadoAoReavaliarRede(ESTADO.OFFLINE, true), ESTADO.SINCRONIZANDO);
  assert.equal(estadoAoReavaliarRede(ESTADO.OFFLINE, false), ESTADO.OFFLINE);
  assert.equal(estadoAoReavaliarRede(ESTADO.SINCRONIZADO, true), ESTADO.SINCRONIZADO);
  assert.equal(estadoAoReavaliarRede(ESTADO.ERRO, true), ESTADO.ERRO);
});

test("falha do listener: offline só com evidência de rede; resto é erro", () => {
  assert.equal(estadoAoFalharListener("unavailable", true), ESTADO.OFFLINE);
  assert.equal(estadoAoFalharListener("permission-denied", false), ESTADO.OFFLINE);
  assert.equal(estadoAoFalharListener("permission-denied", true), ESTADO.ERRO);
});
