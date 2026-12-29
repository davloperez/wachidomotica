import type { HomeAssistant } from "../types";
import { num, st } from "./ha";

/**
 * Coste de la luz según la tarifa contratada (Repsol, «Sin Horarios», peaje 2.0TD).
 *
 * Todo sale solo de la integración «Vivit Energy Portal» (`repsol_vivit`, desde HACS), que lee el Área Cliente de
 * Repsol cada pocos días: importe de la última factura, precio de la energía, potencia y precio de potencia.
 * Los valores de abajo son el **respaldo** (factura nº 61097445395, 1–25 dic 2026, 24 días, 198,94 kWh, 54,28 €)
 * y solo se usan si la integración no da datos (caída, cambio en el portal de Repsol…).
 */
export const REPSOL = {
  ultimaFactura: "sensor.contrato_electricidad_villawachitos_ultima_factura",
  facturaPagada: "binary_sensor.contrato_electricidad_villawachitos_ultima_factura_pagada",
  precioEnergia: "sensor.contrato_electricidad_villawachitos_precio_energia",
  potencia: "sensor.contrato_electricidad_villawachitos_potencia_contratada",
  precioPotenciaPunta: "sensor.contrato_electricidad_villawachitos_precio_potencia_punta",
  precioPotenciaValle: "sensor.contrato_electricidad_villawachitos_precio_potencia_valle",
};

export interface Tarifa {
  /** Término fijo, €/día: potencia × precio de potencia (€/kW·año) de punta y de valle ÷ 365 */
  fijoDia: number;
  /** Energía, €/kWh: precio a cualquier hora + financiación del SNOEE */
  kwh: number;
  /** Financiación del Bono Social, €/día (regulado) */
  bonoDia: number;
  /** Alquiler del contador, €/día (0,13 € en 24 días) */
  contadorDia: number;
  /** Impuesto eléctrico sobre fijo, energía y bono social (regulado) */
  impuestoElectrico: number;
  iva: number;
}

/** Respaldo: precios de la factura de diciembre de 2026. */
export const TARIFA: Tarifa = {
  fijoDia: (4.5 * 36.4 * 2) / 365,
  kwh: 0.0999 + 0.002701,
  bonoDia: 0.024688,
  contadorDia: 0.13 / 24,
  impuestoElectrico: 0.0511269632,
  iva: 0.21,
};
const SNOEE = 0.002701;

/** Última factura de respaldo (la de diciembre de 2026) y los días que cubría. */
export const FACTURA_RESPALDO = { importe: 54.28, dias: 24, periodo: "1–25 dic" };

const positivo = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n) && n > 0;

/** Tarifa con los precios que dé la integración; lo que falte o no tenga sentido sale del respaldo. */
export function tarifaActual(hass: HomeAssistant | undefined): Tarifa {
  const energia = num(hass, REPSOL.precioEnergia);
  const kw = num(hass, REPSOL.potencia);
  const punta = num(hass, REPSOL.precioPotenciaPunta);
  const valle = num(hass, REPSOL.precioPotenciaValle);
  const t = { ...TARIFA };
  // Precios razonables (0,02–0,6 €/kWh; 1–30 kW; 5–100 €/kW·año): si no, se ignoran
  if (energia !== undefined && energia > 0.02 && energia < 0.6) t.kwh = energia + SNOEE;
  if (
    kw !== undefined &&
    kw >= 1 &&
    kw <= 30 &&
    positivo(punta) &&
    positivo(valle) &&
    punta < 100 &&
    valle < 100
  )
    t.fijoDia = (kw * (punta + valle)) / 365;
  return t;
}

/** Importe con impuestos de `kwh` kWh comprados a la red durante `dias` días. */
export function costeLuz(kwh: number, dias: number, t: Tarifa = TARIFA): number {
  const base = t.fijoDia * dias + t.kwh * kwh + t.bonoDia * dias;
  return (base * (1 + t.impuestoElectrico) + t.contadorDia * dias) * (1 + t.iva);
}

/** kWh que explican un importe de factura de `dias` días (inversa de `costeLuz`). */
export function kwhDeFactura(importe: number, dias: number, t: Tarifa = TARIFA): number {
  const base = (importe / (1 + t.iva) - t.contadorDia * dias) / (1 + t.impuestoElectrico);
  return Math.max(0, (base - (t.fijoDia + t.bonoDia) * dias) / t.kwh);
}

/** Lo «normal»: el ritmo de gasto de la última factura. */
export interface Referencia {
  importe: number;
  dias: number;
  periodo: string;
  eurDia: number;
  kwhDia: number;
  pagada?: boolean;
  /** `repsol`: leída de la integración; `respaldo`: la guardada en el código */
  origen: "repsol" | "respaldo";
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/**
 * Periodo de la última factura. La integración solo da el importe, no las fechas. La de diciembre de 2026 cubría
 * del 1 al 25 (24 días); el ciclo de Repsol sigue del 26 al 25 de cada mes, así que para facturas nuevas el periodo
 * cerrado es el que acaba el último día 25.
 */
export function periodoFactura(importe: number, ahora = new Date()): { dias: number; periodo: string } {
  if (Math.abs(importe - FACTURA_RESPALDO.importe) < 0.005) return FACTURA_RESPALDO;
  const fin = new Date(ahora.getFullYear(), ahora.getMonth() - (ahora.getDate() >= 26 ? 0 : 1), 25);
  const ini = new Date(fin.getFullYear(), fin.getMonth() - 1, 26);
  const dias = Math.round((fin.getTime() - ini.getTime()) / 86_400_000) + 1;
  return {
    dias,
    periodo: `${ini.getDate()} ${MESES[ini.getMonth()]}–${fin.getDate()} ${MESES[fin.getMonth()]}`,
  };
}

export function referenciaActual(hass: HomeAssistant | undefined, t: Tarifa, ahora = new Date()): Referencia {
  const leida = num(hass, REPSOL.ultimaFactura);
  const ok = positivo(leida) && leida < 1000;
  const importe = ok ? leida : FACTURA_RESPALDO.importe;
  const { dias, periodo } = ok ? periodoFactura(importe, ahora) : FACTURA_RESPALDO;
  const estado = st(hass, REPSOL.facturaPagada)?.attributes.status;
  return {
    importe,
    dias,
    periodo,
    eurDia: importe / dias,
    kwhDia: kwhDeFactura(importe, dias, t) / dias,
    pagada: ok ? estado === "PAID" : undefined,
    origen: ok ? "repsol" : "respaldo",
  };
}

export interface CosteMes {
  diasMes: number;
  /** Días transcurridos del mes, con la fracción del día de hoy */
  dias: number;
  kwh: number;
  /** Gasto del mes hasta ahora */
  gastado: number;
  /** Lo que llevaríamos gastado al ritmo de la última factura */
  esperadoHoy: number;
  /** Previsión del mes entero */
  estimadoMes: number;
  /** Mes entero al ritmo de la última factura */
  referenciaMes: number;
  kwhDiaActual: number;
  kwhMesEstimado: number;
}

/**
 * Coste del mes natural en curso: gasto hasta ahora y previsión al final del mes.
 * El ritmo de consumo se calcula con lo comprado a la red en lo que va de mes, apoyado en 3 «días» de
 * consumo de referencia para que los primeros días del mes no den previsiones disparatadas.
 */
export function costeMes(kwhMes: number, ref: Referencia, t: Tarifa, ahora = new Date()): CosteMes {
  const diasMes = new Date(ahora.getFullYear(), ahora.getMonth() + 1, 0).getDate();
  const horas = ahora.getHours() + ahora.getMinutes() / 60;
  const dias = Math.min(diasMes, ahora.getDate() - 1 + horas / 24);
  const PRIOR = 3;
  const ritmo = (kwhMes + ref.kwhDia * PRIOR) / (dias + PRIOR);
  const kwhMesEstimado = kwhMes + ritmo * (diasMes - dias);
  return {
    diasMes,
    dias,
    kwh: kwhMes,
    gastado: costeLuz(kwhMes, dias, t),
    esperadoHoy: ref.eurDia * dias,
    estimadoMes: costeLuz(kwhMesEstimado, diasMes, t),
    referenciaMes: ref.eurDia * diasMes,
    kwhDiaActual: dias > 0 ? kwhMes / dias : 0,
    kwhMesEstimado,
  };
}
