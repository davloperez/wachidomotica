/**
 * Robot de piscina (Beatbot Sora 30, integración `beatbot`): estado, errores y aviso de «ha terminado».
 *
 * La integración no guarda historial: todo se deduce del estado actual del sensor «Estado» (`status`),
 * de los atributos del sensor «Error» y de la entidad `vacuum`.
 */
import type { HomeAssistant } from "../types";
import type { Problem } from "./problems";
import { isUnavailable, isOn, st } from "./ha";

/** Entidades de un robot de piscina (las de `DeviceDef` de tipo `poolrobot`). */
export interface PoolRobotEntities {
  entity: string;
  status: string;
  error: string;
  battery: string;
  online: string;
}

export const POOL_ROBOT_STATUS_ES: Record<string, string> = {
  standby: "En espera",
  goto_charge: "Volviendo a cargar",
  charging: "Cargando",
  charge_done: "Carga completa",
  paused: "En pausa",
  cleaning: "Limpiando",
  sleep: "En reposo",
  return_trip: "Volviendo a la base",
  clean_done: "Limpieza terminada",
  remote_control: "Control remoto",
  clean_wait: "Esperando limpieza",
  wifi_connect: "Conectando al Wi-Fi",
  diving: "Sumergiéndose",
  emerge: "Saliendo a la superficie",
  auto_dock: "Acoplándose a la base",
  dock: "Acoplándose a la base",
  finish_connect: "Acoplándose a la base",
  self_cleaning: "Autolimpieza",
  replenish_energy: "Recargando",
  chase_light: "Siguiendo la luz",
  dock_done: "En la base",
};

/** Limpiando de verdad (también al sumergirse, emerger o seguir la luz). */
const CLEANING = ["cleaning", "diving", "emerge", "chase_light", "self_cleaning"];
/**
 * Ya ha terminado y todavía no está en la base: limpieza completada o de camino a ella. Mientras siga
 * en alguno de estos estados hay que ir a sacarlo del agua / esperar a que se acople.
 */
const FINISHED_NOT_DOCKED = ["clean_done", "return_trip", "goto_charge", "auto_dock", "finish_connect"];

/** Errores del sensor «Error» (un atributo booleano por cada uno) en español. */
export const POOL_ROBOT_ERROR_ES: Record<string, string> = {
  dust_box_full: "Depósito de residuos lleno",
  dust_box_loss: "Falta el depósito de residuos",
  power_low: "Batería baja",
  power_cutting: "Corte de energía",
  env_high_temperature: "Temperatura del agua demasiado alta",
  env_low_temperature: "Temperatura del agua demasiado baja",
  motor_error: "Error del motor",
  motor_wheel_left: "Motor de la rueda izquierda",
  motor_wheel_right: "Motor de la rueda derecha",
  motor_thruster_left: "Propulsor izquierdo",
  motor_thruster_right: "Propulsor derecho",
  motor_pump: "Motor de la bomba",
  motor_airpump_left: "Bomba de aire izquierda",
  motor_airpump_right: "Bomba de aire derecha",
  motor_brush: "Motor del cepillo",
  motor_reagent: "Motor del reactivo",
  motor_rod: "Motor de la varilla",
  enter_shawdow_water_error: "Error al entrar en aguas poco profundas",
  trapped: "Atrapado",
  charge_high_temperature: "Temperatura de carga demasiado alta",
  charge_low_temperature: "Temperatura de carga demasiado baja",
  motor_thruster: "Motor del propulsor",
  platform_clean_err: "Error al limpiar la plataforma",
};

const workStatus = (h: HomeAssistant | undefined, r: PoolRobotEntities): string =>
  st(h, r.status)?.state ?? "";

export const poolRobotOnline = (h: HomeAssistant | undefined, r: PoolRobotEntities): boolean =>
  isOn(h, r.online);

/** Minutos sin conexión antes de avisar (la nube de Beatbot se corta unos segundos varias veces al día). */
const OFFLINE_GRACE_MIN = 10;

/** ¿Lleva sin conexión más del margen? Los cortes breves de la nube no cuentan. */
export function poolRobotOffline(h: HomeAssistant | undefined, r: PoolRobotEntities): boolean {
  if (poolRobotOnline(h, r)) return false;
  const since = Date.parse(st(h, r.online)?.last_changed ?? "");
  return !since || Date.now() - since > OFFLINE_GRACE_MIN * 60_000;
}

/** ¿Está limpiando ahora? (anima el marcador y la tarjeta) */
export function poolRobotCleaning(h: HomeAssistant | undefined, r: PoolRobotEntities): boolean {
  return poolRobotOnline(h, r) && CLEANING.includes(workStatus(h, r));
}

/** ¿Ha terminado de limpiar y aún no está conectado a la base de carga? */
export function poolRobotFinished(h: HomeAssistant | undefined, r: PoolRobotEntities): boolean {
  return poolRobotOnline(h, r) && FINISHED_NOT_DOCKED.includes(workStatus(h, r));
}

/** Estado en español (el del sensor; si no se conoce, el texto tal cual). */
export function poolRobotStatusText(h: HomeAssistant | undefined, r: PoolRobotEntities): string {
  const e = st(h, r.status);
  if (!e || isUnavailable(e)) return "Sin conexión";
  if (!poolRobotOnline(h, r)) return "Sin conexión";
  return POOL_ROBOT_STATUS_ES[e.state] ?? e.state;
}

/** Errores activos, en español: los atributos a `true` del sensor «Error» (o su estado si no es «none»). */
export function poolRobotErrors(h: HomeAssistant | undefined, r: PoolRobotEntities): string[] {
  const e = st(h, r.error);
  if (!e || isUnavailable(e)) return [];
  const keys = Object.entries(e.attributes)
    .filter(([k, v]) => v === true && k in POOL_ROBOT_ERROR_ES)
    .map(([k]) => k);
  if (!keys.length && e.state !== "none") keys.push(e.state);
  return keys.map((k) => POOL_ROBOT_ERROR_ES[k] ?? k);
}

/** Problemas del robot de piscina para la tarjeta y los avisos. */
export function poolRobotProblems(h: HomeAssistant | undefined, r: PoolRobotEntities): Problem[] {
  if (!h || !st(h, r.entity)) return [];
  if (isUnavailable(st(h, r.entity)) || !poolRobotOnline(h, r))
    return poolRobotOffline(h, r) ? [{ level: "info", text: "Robot de piscina sin conexión" }] : [];
  const out: Problem[] = poolRobotErrors(h, r).map((text) => ({ level: "warn" as const, text }));
  if (poolRobotFinished(h, r))
    out.push({ level: "info", text: "Ha terminado de limpiar: recógelo si no vuelve solo a la base" });
  return out;
}
