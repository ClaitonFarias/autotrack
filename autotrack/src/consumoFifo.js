const TOLERANCIA_LITROS = 1e-9;
const DATA_SEM_LIMITE = "9999-12-31";
const ORDEM_ABASTECIMENTO = 0;
const ORDEM_PERCURSO = 1;

// Último abastecimento antes do início; se não houver, o primeiro depois. Converte o saldo inicial em R$ para litros.
export const precoReferenciaDe = (abastecimentos, dataInicio) => {
  const porData = [...abastecimentos].sort((a, b) => a.date.localeCompare(b.date));
  const antes = porData.filter(f => f.date < dataInicio);
  const escolhido = antes.length ? antes[antes.length - 1] : porData.find(f => f.date >= dataInicio);
  return escolhido ? +escolhido.pricePerLiter : 0;
};

const montarEventos = (percursos, abastecimentos, dataInicio, ate) => {
  const dentroDoPeriodo = (item) => item.date >= dataInicio && item.date <= ate;
  const eventos = [
    ...abastecimentos.filter(dentroDoPeriodo).map(item => ({ tipo: ORDEM_ABASTECIMENTO, item, km: 0 })),
    ...percursos.filter(dentroDoPeriodo).map(item => ({ tipo: ORDEM_PERCURSO, item, km: +item.kmInitial })),
  ];
  // Sort estável: abastecimentos do mesmo dia entram antes dos percursos
  return eventos.sort((a, b) => a.item.date.localeCompare(b.item.date) || a.tipo - b.tipo || a.km - b.km);
};

const somar = (itens, campo) => itens.reduce((total, item) => total + item[campo], 0);

// Consumo por lotes (FIFO): cada abastecimento é um lote; percursos consomem do mais antigo.
// Litros sem lote viram dívida, quitada pelos próximos abastecimentos ao preço deles.
export const calcularConsumoFifo = ({
  percursos, abastecimentos, dataInicio, saldoInicialReais, precoReferencia, mediaDoMes, ate = DATA_SEM_LIMITE,
}) => {
  const lotes = [];
  const dividas = [];
  const porPercurso = {};
  let ultimoPreco = precoReferencia;

  const litrosDoSaldoInicial = precoReferencia > 0 ? Math.abs(saldoInicialReais) / precoReferencia : 0;
  if (saldoInicialReais > 0) lotes.push({ litros: litrosDoSaldoInicial, preco: precoReferencia });
  if (saldoInicialReais < 0) dividas.push({ idPercurso: null, litros: litrosDoSaldoInicial });

  const receberAbastecimento = ({ liters, pricePerLiter }) => {
    let disponivel = +liters;
    const preco = +pricePerLiter;
    ultimoPreco = preco;
    while (dividas.length && disponivel > TOLERANCIA_LITROS) {
      const divida = dividas[0];
      const quitado = Math.min(disponivel, divida.litros);
      if (divida.idPercurso) porPercurso[divida.idPercurso].custo += quitado * preco;
      divida.litros -= quitado;
      disponivel -= quitado;
      if (divida.litros <= TOLERANCIA_LITROS) dividas.shift();
    }
    if (disponivel > TOLERANCIA_LITROS) lotes.push({ litros: disponivel, preco });
  };

  const consumir = (percurso) => {
    const media = percurso.avgKmL || mediaDoMes(percurso.date.slice(0, 7));
    const litros = (percurso.kmFinal - percurso.kmInitial) / media;
    const resultado = { litros, custo: 0, provisorio: false };
    porPercurso[percurso.id] = resultado;
    let faltante = litros;
    while (faltante > TOLERANCIA_LITROS && lotes.length) {
      const lote = lotes[0];
      const retirado = Math.min(faltante, lote.litros);
      resultado.custo += retirado * lote.preco;
      lote.litros -= retirado;
      faltante -= retirado;
      if (lote.litros <= TOLERANCIA_LITROS) lotes.shift();
    }
    if (faltante > TOLERANCIA_LITROS) dividas.push({ idPercurso: percurso.id, litros: faltante });
  };

  montarEventos(percursos, abastecimentos, dataInicio, ate).forEach(({ tipo, item }) => {
    if (tipo === ORDEM_ABASTECIMENTO) receberAbastecimento(item);
    else consumir(item);
  });

  // Dívida ainda aberta: o custo do trecho sem lote é provisório, no último preço conhecido
  dividas.forEach(({ idPercurso, litros }) => {
    if (!idPercurso) return;
    porPercurso[idPercurso].custo += litros * ultimoPreco;
    porPercurso[idPercurso].provisorio = true;
  });

  const litrosDivida = somar(dividas, "litros");
  const valorSaldo = lotes.reduce((total, lote) => total + lote.litros * lote.preco, 0);
  return {
    porPercurso,
    lotes,
    litrosSaldo: somar(lotes, "litros"),
    litrosDivida,
    saldoReais: valorSaldo - litrosDivida * ultimoPreco,
  };
};
