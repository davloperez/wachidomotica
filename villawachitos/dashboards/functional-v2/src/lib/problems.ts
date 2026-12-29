/**
 * Problemas reales de cada dispositivo, en español. Es la fuente única que comparten las tarjetas de las
 * estancias (`devices.ts`, que muestran un banner con el problema) y los avisos (`alerts.ts`, que lo ponen como
 * detalle), para que el aviso y la tarjeta a la que lleva digan siempre lo mismo.
 */
import type { HomeAssistant } from "../types";
import { ENERGY, FRIDGE, WATER_HEATER, type DeviceDef } from "../house/rooms";
import { isOn, isUnavailable, num, st } from "./ha";
import { waterHeaterErrors } from "./water-heater";
import { poolRobotProblems } from "./poolrobot";

export interface Problem {
  level: "bad" | "warn" | "info";
  text: string;
}

/** `binary_sensor` de avería que no son relevantes en el panel. */
const IGNORE = [/connectif/, /cpu_vulnerabilities/];

/** `binary_sensor` de clase `problem` que existen en HA (menos los ignorados y el arenero, que tiene su regla). */
export function problemSensors(hass: HomeAssistant): string[] {
  return Object.values(hass.states)
    .filter(
      (e) =>
        e.entity_id.startsWith("binary_sensor.") &&
        e.attributes.device_class === "problem" &&
        !IGNORE.some((re) => re.test(e.entity_id)) &&
        !e.entity_id.includes("arenero"),
    )
    .map((e) => e.entity_id);
}

/** Averías activas (sensores `problem` encendidos) cuyo id cumple `re`. */
const activeProblems = (h: HomeAssistant | undefined, re: RegExp): string[] =>
  h ? problemSensors(h).filter((id) => re.test(id) && isOn(h, id)) : [];

/** Errores del robot (Dreame) que informa el atributo `faults`/`error`, traducidos. */
const DREAME_ES: Record<string, string> = {
  "clean mop pad": "Limpia la almohadilla de la mopa",
  "mop pad not installed": "Falta la almohadilla de la mopa",
  "mop pad is not installed": "Falta la almohadilla de la mopa",
  "mop pad is dirty": "La almohadilla de la mopa está sucia",
  "water tank is empty": "El depósito de agua limpia está vacío",
  "clean water tank empty": "El depósito de agua limpia está vacío",
  "dirty water tank full": "El depósito de agua sucia está lleno",
  "dirty water tank is full": "El depósito de agua sucia está lleno",
  "dust bag full": "La bolsa de polvo está llena",
  "dust bag is full": "La bolsa de polvo está llena",
  "dust bag is not installed": "Falta la bolsa de polvo",
  "main brush tangled": "El cepillo principal está enredado",
  "side brush tangled": "El cepillo lateral está enredado",
  "wheel suspended": "Las ruedas no tocan el suelo",
  "robot stuck": "El robot está atascado",
  stuck: "El robot está atascado",
  "low battery": "Batería baja",
  "filter blocked": "El filtro está obstruido",
  "bumper stuck": "El parachoques está atascado",
  "cliff sensor error": "Sensor de caída sucio o bloqueado",
  "lidar blocked": "El sensor láser (LDS) está bloqueado",
  "lds blocked": "El sensor láser (LDS) está bloqueado",
  "charging error": "Error de carga: revisa los contactos",
  "no error": "",
};

const dreameText = (raw: string): string => DREAME_ES[raw.trim().toLowerCase()] ?? raw;

/** Problemas del robot aspirador: errores del atributo `faults` / `error`, sensor de avería y mantenimiento. */
export function vacuumProblems(h: HomeAssistant | undefined, entity: string): Problem[] {
  const e = st(h, entity);
  if (!e) return [];
  if (isUnavailable(e)) return [{ level: "info", text: "Robot sin conexión" }];
  const out: Problem[] = [];
  const a = e.attributes as Record<string, unknown>;
  const faults =
    a.faults && typeof a.faults === "object"
      ? Object.values(a.faults as Record<string, unknown>).map((v) => String(v))
      : [];
  const err = typeof a.error === "string" ? a.error : "";
  const texts = (faults.length ? faults : err ? [err] : []).map(dreameText).filter(Boolean);
  for (const t of texts) out.push({ level: "warn", text: t });
  const sensors = activeProblems(h, new RegExp(entity.split(".")[1]));
  if (!out.length && (sensors.length || e.state === "error"))
    out.push({ level: "warn", text: "Avería sin detalle: abre la app del robot" });
  return out;
}

/** Problemas de un dispositivo de estancia; lista vacía si está todo bien. */
export function deviceProblems(h: HomeAssistant | undefined, d: DeviceDef): Problem[] {
  if (!h) return [];
  switch (d.type) {
    case "vacuum":
      return vacuumProblems(h, d.entity);
    case "poolrobot":
      return poolRobotProblems(h, d);
    case "hvac": {
      const out: Problem[] = activeProblems(h, /aidoo/).map((id) => ({
        level: "warn" as const,
        text: `Avería del climatizador (${String(h.states[id]?.attributes.friendly_name ?? id)})`,
      }));
      if (isUnavailable(st(h, d.entity)))
        out.push({ level: "info", text: "Sin conexión con el climatizador" });
      return out;
    }
    case "fridge": {
      const out: Problem[] = activeProblems(h, /frigo/).map((id) => ({
        level: "warn" as const,
        text: `Avería del frigorífico (${String(h.states[id]?.attributes.friendly_name ?? id)})`,
      }));
      const t = num(h, FRIDGE.sensors.fridge);
      if (t !== undefined && t > 9)
        out.push({ level: "warn", text: `Frigorífico demasiado caliente: ${Math.round(t)}° (máx. 9°)` });
      return out;
    }
    case "dishwasher": {
      const on = (id: string) => ["on", "present", "true"].includes(st(h, id)?.state ?? "");
      const out: Problem[] = [];
      if (on(d.salt)) out.push({ level: "info", text: "Falta sal" });
      if (on(d.rinse)) out.push({ level: "info", text: "Falta abrillantador" });
      if (st(h, d.state)?.state?.toLowerCase() === "actionrequired")
        out.push({ level: "warn", text: "El lavavajillas requiere atención" });
      return out;
    }
    case "washer":
      return st(h, d.status)?.state === "Terminada"
        ? [{ level: "info", text: "Terminada: hay que tender la ropa" }]
        : [];
    case "litter":
      return isOn(h, d.full)
        ? [{ level: "warn", text: "Cubo de residuos lleno: vacíalo" }]
        : isOn(h, d.clean)
          ? [{ level: "info", text: "Necesita limpieza" }]
          : [];
    case "waterheater": {
      const out: Problem[] = waterHeaterErrors(h).map((t) => ({
        level: "warn" as const,
        text: `Error: ${t}`,
      }));
      if (st(h, WATER_HEATER.sensors.pump)?.state === "lockout")
        out.push({ level: "warn", text: "Bomba de calor bloqueada (lockout)" });
      if (st(h, d.entity)?.state === "unavailable")
        out.push({ level: "info", text: "Sin conexión con Ariston NET" });
      return out;
    }
    case "energy": {
      const soc = num(h, ENERGY.sensors.soc);
      return soc !== undefined && soc < 15
        ? [{ level: "warn", text: `Batería solar baja: ${Math.round(soc)} %` }]
        : [];
    }
    default:
      return [];
  }
}
