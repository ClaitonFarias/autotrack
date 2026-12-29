import { test } from "node:test";
import assert from "node:assert/strict";
import { calcularConsumoFifo, precoReferenciaDe } from "./consumoFifo.js";

const MEDIA_10 = () => 10;

const abastecimento = (id, date, liters, pricePerLiter) => ({ id, date, liters, pricePerLiter });
const percurso = (id, date, kmInitial, kmFinal, avgKmL = null) => ({ id, date, kmInitial, kmFinal, avgKmL });

const calcular = (entrada) => calcularConsumoFifo({
  percursos: [], abastecimentos: [], dataInicio: "2026-12-01", saldoInicialReais: 0,
  precoReferencia: 0, mediaDoMes: MEDIA_10, ...entrada,
});

const quase = (atual, esperado) => assert.ok(Math.abs(atual - esperado) < 1e-6, `${atual} != ${esperado}`);

test("percurso consome do lote e custa litros x preço do lote", () => {
  const r = calcular({
    abastecimentos: [abastecimento("a", "2026-12-02", 20, 6)],
    percursos: [percurso("p", "2026-12-03", 1000, 1050)],
  });
  quase(r.porPercurso.p.litros, 5);
  quase(r.porPercurso.p.custo, 30);
  assert.equal(r.porPercurso.p.provisorio, false);
  quase(r.litrosSaldo, 15);
  quase(r.saldoReais, 90);
});

test("percurso que atravessa dois lotes soma cada pedaço com o preço do seu lote", () => {
  const r = calcular({
    abastecimentos: [abastecimento("a", "2026-12-02", 3, 5), abastecimento("b", "2026-12-03", 10, 7)],
    percursos: [percurso("p", "2026-12-04", 1000, 1050)], // 5 L: 3 a R$5 + 2 a R$7
  });
  quase(r.porPercurso.p.custo, 3 * 5 + 2 * 7);
  quase(r.litrosSaldo, 8);
  quase(r.saldoReais, 8 * 7);
});

test("sem saldo o percurso fica provisório no último preço e o abastecimento seguinte quita ao preço novo", () => {
  const antes = calcular({
    abastecimentos: [abastecimento("a", "2026-12-02", 2, 5)],
    percursos: [percurso("p", "2026-12-03", 1000, 1050)], // 5 L: 2 do lote, 3 em dívida
  });
  assert.equal(antes.porPercurso.p.provisorio, true);
  quase(antes.porPercurso.p.custo, 2 * 5 + 3 * 5);
  quase(antes.litrosDivida, 3);
  quase(antes.saldoReais, -15);

  const depois = calcular({
    abastecimentos: [abastecimento("a", "2026-12-02", 2, 5), abastecimento("b", "2026-12-04", 10, 8)],
    percursos: [percurso("p", "2026-12-03", 1000, 1050)],
  });
  assert.equal(depois.porPercurso.p.provisorio, false);
  quase(depois.porPercurso.p.custo, 2 * 5 + 3 * 8);
  quase(depois.litrosDivida, 0);
  quase(depois.litrosSaldo, 7);
});

test("saldo inicial positivo vira lote ao preço de referência", () => {
  const r = calcular({ saldoInicialReais: 120, precoReferencia: 6, percursos: [percurso("p", "2026-12-02", 1000, 1050)] });
  quase(r.porPercurso.p.custo, 30); // 5 L x R$6
  quase(r.litrosSaldo, 15);
  quase(r.saldoReais, 90);
});

test("saldo inicial negativo vira dívida em litros quitada pelo primeiro abastecimento", () => {
  const r = calcular({
    saldoInicialReais: -60, precoReferencia: 6, // deve 10 L
    abastecimentos: [abastecimento("a", "2026-12-02", 25, 8)],
  });
  quase(r.litrosDivida, 0);
  quase(r.litrosSaldo, 15);
  quase(r.saldoReais, 15 * 8);
});

test("no mesmo dia o abastecimento entra antes do percurso", () => {
  const r = calcular({
    abastecimentos: [abastecimento("a", "2026-12-02", 10, 6)],
    percursos: [percurso("p", "2026-12-02", 1000, 1050)],
  });
  assert.equal(r.porPercurso.p.provisorio, false);
  quase(r.porPercurso.p.custo, 30);
});

test("ignora eventos antes da data de início e depois do limite", () => {
  const r = calcular({
    abastecimentos: [abastecimento("velho", "2026-11-30", 50, 1), abastecimento("a", "2026-12-02", 10, 6), abastecimento("futuro", "2026-12-20", 10, 9)],
    percursos: [percurso("antigo", "2026-11-29", 0, 100), percurso("p", "2026-12-03", 1000, 1050)],
    ate: "2026-12-10",
  });
  assert.equal(r.porPercurso.antigo, undefined);
  quase(r.litrosSaldo, 5);
  quase(r.saldoReais, 30);
});

test("média do percurso tem prioridade sobre a média do mês", () => {
  const r = calcular({
    abastecimentos: [abastecimento("a", "2026-12-02", 20, 6)],
    percursos: [percurso("p1", "2026-12-03", 1000, 1050, 12.5), percurso("p2", "2026-12-03", 1050, 1100)],
  });
  quase(r.porPercurso.p1.litros, 4);
  quase(r.porPercurso.p2.litros, 5);
});

test("precoReferenciaDe usa o último abastecimento antes do início, senão o primeiro depois", () => {
  const lista = [abastecimento("a", "2026-11-10", 1, 5), abastecimento("b", "2026-11-28", 1, 5.95), abastecimento("c", "2026-12-08", 1, 6.15)];
  assert.equal(precoReferenciaDe(lista, "2026-12-01"), 5.95);
  assert.equal(precoReferenciaDe([lista[2]], "2026-12-01"), 6.15);
  assert.equal(precoReferenciaDe([], "2026-12-01"), 0);
});
