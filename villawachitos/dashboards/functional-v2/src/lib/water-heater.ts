/**
 * Termo de ACS (Ariston NET): textos en español y lectura de sus errores, compartidos por la tarjeta
 * del termo (`devices.ts`), su marcador del plano (`layers.ts`) y los avisos (`alerts.ts`).
 */
import type { HomeAssistant } from "../types";
import { num, st } from "./ha";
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
