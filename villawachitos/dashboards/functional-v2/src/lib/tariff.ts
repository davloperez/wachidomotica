/**
 * Coste de la luz según la tarifa contratada (Repsol, «Sin Horarios», peaje 2.0TD, 4,5 kW).
 * Precios sacados de la factura nº 61097445395 (1–25 dic 2026, 24 días facturados, 198,94 kWh, 54,28 €).
 * Si cambia la tarifa o los precios regulados, basta con actualizar `TARIFA` y `REFERENCIA`.
 */
export const TARIFA = {
  /** Término fijo: 4,5 kW × 0,099726027 €/kW·día en cada uno de los dos periodos (punta y valle) */
  fijoDia: 4.5 * 0.099726027 * 2,
  /** Energía: 0,0999 €/kWh a cualquier hora + financiación del SNOEE (0,002701 €/kWh) */
  kwh: 0.0999 + 0.002701,
  /** Financiación del Bono Social, €/día */
  bonoDia: 0.024688,
  /** Alquiler del contador: 0,13 € en 24 días */
  contadorDia: 0.13 / 24,
  /** Impuesto eléctrico: 5,11269632 % sobre fijo, energía y bono social */
  impuestoElectrico: 0.0511269632,
  iva: 0.21,
};

/** Consumo medio de la última factura (198,94 kWh en 24 días): lo que se considera «lo normal». */
export const REFERENCIA = {
  kwhDia: 198.94 / 24,
  /** Importe total de esa factura, para mostrarlo como contexto */
  factura: 54.28,
  periodo: "1–25 dic",
};

/** Importe con impuestos de `kwh` kWh comprados a la red durante `dias` días. */
export function costeLuz(kwh: number, dias: number): number {
  const base = TARIFA.fijoDia * dias + TARIFA.kwh * kwh + TARIFA.bonoDia * dias;
  return (base * (1 + TARIFA.impuestoElectrico) + TARIFA.contadorDia * dias) * (1 + TARIFA.iva);
}

export interface CosteMes {
  diasMes: number;
  /** Días transcurridos del mes, con la fracción del día de hoy */
  dias: number;
  kwh: number;
  /** Gasto del mes hasta ahora */
  gastado: number;
  /** Lo que llevaríamos gastado con el consumo de la última factura */
  esperadoHoy: number;
  /** Previsión del mes entero */
  estimadoMes: number;
  /** Mes entero con el consumo de la última factura */
  referenciaMes: number;
  kwhDiaActual: number;
  kwhMesEstimado: number;
}

/**
 * Coste del mes natural en curso: gasto hasta ahora y previsión al final del mes.
 * El ritmo de consumo se calcula con lo comprado a la red en lo que va de mes, apoyado en 3 «días» de
 * consumo de referencia para que los primeros días del mes no den previsiones disparatadas.
 */
export function costeMes(kwhMes: number, ahora = new Date()): CosteMes {
  const diasMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0).getDate();
  const horas = ahora.getHours() + ahora.getMinutes() / 60;
  const dias = Math.min(diasMes, ahora.getDate() - 1 + horas / 24);
  const PRIOR = 3;
  const ritmo = (kwhMes + REFERENCIA.kwhDia * PRIOR) / (dias + PRIOR);
  const kwhMesEstimado = kwhMes + ritmo * (diasMes - dias);
  return {
    diasMes,
    dias,
    kwh: kwhMes,
    gastado: costeLuz(kwhMes, dias),
    esperadoHoy: costeLuz(REFERENCIA.kwhDia * dias, dias),
    estimadoMes: costeLuz(kwhMesEstimado, diasMes),
    referenciaMes: costeLuz(REFERENCIA.kwhDia * diasMes, diasMes),
    kwhDiaActual: dias > 0 ? kwhMes / dias : 0,
    kwhMesEstimado,
  };
}
