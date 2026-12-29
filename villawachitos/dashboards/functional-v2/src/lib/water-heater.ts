/**
 * Termo de ACS (Ariston NET): textos en español y lectura de sus errores, compartidos por la tarjeta
 * del termo (`devices.ts`), su marcador del plano (`layers.ts`) y los avisos (`alerts.ts`).
 */
import type { HomeAssistant } from "../types";
import { num, st } from "./ha";
import { attributeSeries } from "./data";
import { WATER_HEATER } from "../plan/house-plan";

const S = WATER_HEATER.sensors;

/** Modos del termo (`operation_mode` del `water_heater`), en el orden en que se ofrecen. */
export const WH_MODES: [mode: string, label: string][] = [
  ["GREEN", "Green"],
  ["GREEN_PLUS", "Green+"],
  ["COMFORT", "Comfort"],
  ["FAST", "Fast"],
  ["AUTO", "Auto"],
];

/** Estado de la bomba de calor (`heat_pump_state`). */
export const WH_PUMP_ES: Record<string, string> = {
  idle: "En reposo",
  heating: "Calentando",
  antilegionella: "Ciclo antilegionela",
  antifreeze: "Antihielo",
  lockout: "Bomba bloqueada",
  unavailable: "Sin conexión",
  unknown: "Sin datos",
};

/** Errores activos del termo: el atributo `errors` del contador (cadenas u objetos con código y texto). */
export function waterHeaterErrors(h: HomeAssistant | undefined): string[] {
  const count = num(h, S.errors) ?? 0;
  const raw = st(h, S.errors)?.attributes.errors;
  const list = Array.isArray(raw) ? raw : [];
  const texts = list.map((e) => {
    if (typeof e === "string" || typeof e === "number") return String(e);
    if (e && typeof e === "object") {
      const o = e as Record<string, unknown>;
      const code = o.code ?? o.fault ?? o.err ?? o.id;
      const desc = o.description ?? o.desc ?? o.message ?? o.name;
      if (code !== undefined || desc !== undefined)
        return [code, desc].filter((x) => x !== undefined && x !== "").join(" · ");
      return JSON.stringify(e);
    }
    return "Error desconocido";
  });
  if (texts.length) return texts;
  return count > 0 ? [`${count} error${count > 1 ? "es" : ""} sin detalle`] : [];
}

/** ¿Hay algo mal en el termo (errores o bomba bloqueada)? Pinta su marcador como aviso. */
export function waterHeaterFault(h: HomeAssistant | undefined): boolean {
  return waterHeaterErrors(h).length > 0 || st(h, S.pump)?.state === "lockout";
}

/** Margen bajo la temperatura objetivo a partir del cual el agua «no ha llegado» (°C). */
export const WH_COLD_MARGIN = 8;
/** Horas hacia atrás en las que se busca la temperatura máxima alcanzada. */
export const WH_PEAK_HOURS = 12;
/** Si la bomba lleva calentando menos de estas horas, se da por buena aunque el agua siga fría. */
export const WH_HEATING_GRACE_H = 5;

const PEAK_TTL = 5 * 60_000;
let peak: { at: number; max: number | undefined } = { at: 0, max: undefined };

/**
 * Temperatura máxima del agua en las últimas `WH_PEAK_HOURS` horas (historial del `water_heater`, que
 * no tiene estadísticas). Se guarda aquí porque las reglas de `alerts.ts` son síncronas: quien tenga
 * `hass` la refresca (como mucho cada 5 min) y repinta si cambia. Devuelve `true` si el valor cambió.
 */
export async function refreshWaterHeaterPeak(h: HomeAssistant | undefined): Promise<boolean> {
  if (!h || Date.now() - peak.at < PEAK_TTL) return false;
  peak = { ...peak, at: Date.now() };
  try {
    const res = await attributeSeries(
      h,
      WATER_HEATER.entity,
      ["current_temperature"],
      new Date(Date.now() - WH_PEAK_HOURS * 3600_000),
    );
    const vals = (res.current_temperature ?? []).map((p) => p[1]);
    const max = vals.length ? Math.max(...vals) : undefined;
    const changed = max !== peak.max;
    peak = { at: Date.now(), max };
    return changed;
  } catch (err) {
    console.warn("[functional-v2] temperatura máxima del termo", err);
    return false;
  }
}

/**
 * Agua que no ha llegado a calentarse: la temperatura actual **y** la máxima de las últimas
 * `WH_PEAK_HOURS` horas están por debajo del objetivo menos `WH_COLD_MARGIN`. Así no salta por el
 * enfriamiento normal tras una ducha (el máximo del día sí llegó), ni mientras la bomba está
 * calentando de forma normal. Sin aviso si el termo está apagado, de vacaciones o sin conexión.
 */
export function waterHeaterCold(
  h: HomeAssistant | undefined,
): { now: number; max: number; target: number } | undefined {
  const w = st(h, WATER_HEATER.entity);
  const now = w?.attributes.current_temperature;
  const target = w?.attributes.temperature;
  if (!w || typeof now !== "number" || typeof target !== "number") return undefined;
  if (st(h, S.power)?.state === "off" || st(h, S.holiday)?.state === "on") return undefined;
  const limit = target - WH_COLD_MARGIN;
  const max = Math.max(now, peak.max ?? now);
  if (max >= limit) return undefined;
  const heating = st(h, S.heating);
  if (
    heating?.state === "on" &&
    Date.now() - Date.parse(heating.last_changed) < WH_HEATING_GRACE_H * 3600_000
  )
    return undefined;
  return { now, max, target };
}
