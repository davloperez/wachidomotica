/**
 * Catálogo de avisos de la vista general. Cada aviso posible es una `AlertRule` (grupo, niveles,
 * cuándo salta, entidades que vigila y cómo se evalúa). El panel de _Avisos_ enseña solo los que se
 * cumplen (`computeAlerts`); la hoja «Todos los avisos» enseña todo el catálogo, activo o no
 * (`alertCatalog`).
 *
 * ⚠ Al añadir o quitar un aviso, o un dispositivo que genera avisos, hay que tocar AQUÍ la regla
 * correspondiente (ver `CLAUDE.md`): lo que salga de `rooms.ts` (puertas, fugas, electrodomésticos…)
 * se recoge solo, lo demás necesita su regla.
 */
import type { HomeAssistant } from "../types";
import { FRIDGE, ROOMS_DEF, ENERGY, ROOM_BY_ID, WATER_HEATER, type DeviceDef } from "../house/rooms";
import { WH_COLD_MARGIN, WH_PEAK_HOURS, waterHeaterCold, waterHeaterErrors } from "./water-heater";
import { poolRobotErrors, poolRobotFinished, poolRobotOffline, poolRobotStatusText } from "./poolrobot";
import { problemSensors, vacuumProblems } from "./problems";
import { isOn, isUnavailable, num, st } from "./ha";
import { weatherAlerts, weatherSensorIds } from "./weather";
import {
  DOORBELL,
  LAUNDRY_LEAK,
  LEAK_ALERT_HELPER,
  LEAK_PLACES,
  OSMOSIS_LEAK,
  SMOKE,
  VACUUM_LEAK,
} from "./priority";

export type Level = "bad" | "warn" | "info";

export interface Alert {
  level: Level;
  title: string;
  detail?: string;
  room?: string;
  since?: string;
}

/** Datos con los que se evalúa una regla. */
export interface AlertCtx {
  hass: HomeAssistant;
  alarm?: string;
  weather?: string[];
}

export interface AlertRule {
  id: string;
  /** Sección de la hoja «Todos los avisos» */
  group: string;
  /** Niveles que puede tener (el aviso real trae el suyo) */
  levels: Level[];
  title: string;
  /** Condición, en una frase: «Salta si…» */
  when: string;
  /** Alerta a pantalla completa (`priority.ts`): no sale en el panel de Avisos */
  fullscreen?: boolean;
  /** Entidades que vigila (para contarlas y listarlas) */
  entities: (c: AlertCtx) => string[];
  /** Avisos activos ahora (lista vacía = no aplica) */
  check: (c: AlertCtx) => Alert[];
}

/** Prefijo de las entidades del robot aspirador (sus averías se sitúan en el salón, donde está la base) */
const VACUUM_ID = VACUUM_LEAK.vacuum.split(".")[1];

/** Dispositivos de un tipo en todas las estancias, con la estancia a la que pertenecen. */
function devicesOf<T extends DeviceDef["type"]>(
  type: T,
): { room: string; dev: Extract<DeviceDef, { type: T }> }[] {
  return ROOMS_DEF.flatMap((r) =>
    r.devices
      .filter((d): d is Extract<DeviceDef, { type: T }> => d.type === type)
      .map((dev) => ({ room: r.id, dev })),
  );
}

const leakSensors = (): (readonly [string, string | undefined])[] => [
  ...ROOMS_DEF.flatMap((r) => (r.leaks ?? []).map((l) => [l, r.id] as const)),
];
const doors = () => ROOMS_DEF.flatMap((r) => (r.doors ?? []).map((d) => ({ ...d, room: r.id })));
const gates = () => devicesOf("gates").flatMap(({ room, dev }) => dev.gates.map((g) => ({ ...g, room })));

const since = (c: AlertCtx, id: string) => st(c.hass, id)?.last_changed;

/**
 * El orden importa: a igual nivel, el panel de Avisos respeta el de este array.
 * Las reglas `fullscreen` van al final y no cuentan para el panel de Avisos.
 */
export const ALERT_RULES: AlertRule[] = [
  // ── Seguridad ───────────────────────────────────────────────────────────
  {
    id: "alarm-triggered",
    group: "Seguridad",
    levels: ["bad"],
    title: "Alarma disparada",
    when: "La alarma de la vivienda está disparada",
    entities: (c) => (c.alarm ? [c.alarm] : []),
    check: (c) => {
      const a = st(c.hass, c.alarm);
      return a?.state === "triggered"
        ? [{ level: "bad", title: "Alarma disparada", since: a.last_changed }]
        : [];
    },
  },
  {
    id: "alarm-pending",
    group: "Seguridad",
    levels: ["bad"],
    title: "Prealarma",
    when: "La alarma está en cuenta atrás antes de dispararse",
    entities: (c) => (c.alarm ? [c.alarm] : []),
    check: (c) => {
      const a = st(c.hass, c.alarm);
      return a?.state === "pending"
        ? [{ level: "bad", title: "Prealarma: desconecta si es una falsa alarma", since: a.last_changed }]
        : [];
    },
  },
  // ── Agua ────────────────────────────────────────────────────────────────
  {
    id: "leak",
    group: "Agua",
    levels: ["bad"],
    title: "Fuga de agua",
    when: "Un sensor de agua detecta humedad",
    entities: () => leakSensors().map(([id]) => id),
    check: (c) =>
      leakSensors()
        .filter(([id]) => isOn(c.hass, id))
        .map(([id, room]) => ({
          level: "bad" as const,
          title: "Fuga de agua",
          detail: friendly(c.hass, id),
          room,
          since: since(c, id),
        })),
  },
  {
    id: "leak-latched",
    group: "Agua",
    levels: ["bad"],
    title: "Alerta de fuga activa",
    when: "La alerta de fuga (LEDs parpadeando en rojo) sigue activa con los sensores ya secos: se desactiva sola a los 30 s o con el botón del aviso de Telegram",
    entities: () => [LEAK_ALERT_HELPER],
    check: (c) =>
      isOn(c.hass, LEAK_ALERT_HELPER) && !Object.keys(LEAK_PLACES).some((id) => isOn(c.hass, id))
        ? [
            {
              level: "bad",
              title: "Alerta de fuga activa",
              detail: "Sensores secos; se desactiva en unos segundos",
              since: since(c, LEAK_ALERT_HELPER),
            },
          ]
        : [],
  },
  // ── Puertas ─────────────────────────────────────────────────────────────
  {
    id: "door-open",
    group: "Puertas",
    levels: ["warn"],
    title: "Puerta abierta",
    when: "Una puerta con sensor de contacto está abierta",
    entities: () => doors().map((d) => d.entity),
    check: (c) =>
      doors()
        .filter((d) => isOn(c.hass, d.entity))
        .map((d) => ({
          level: "warn" as const,
          title: `${d.name} abierta`,
          room: d.room,
          since: since(c, d.entity),
        })),
  },
  {
    id: "gate-open",
    group: "Puertas",
    levels: ["info"],
    title: "Puerta de la parcela abierta",
    when: "Una puerta del jardín o del garaje está abierta",
    entities: () => gates().map((g) => g.entity),
    check: (c) =>
      gates()
        .filter((g) => isOn(c.hass, g.entity))
        .map((g) => ({
          level: "info" as const,
          title: `Puerta ${g.name.toLowerCase()} abierta`,
          room: g.room,
          since: since(c, g.entity),
        })),
  },
  // ── Cocina ──────────────────────────────────────────────────────────────
  {
    id: "fridge-door",
    group: "Cocina",
    levels: ["warn"],
    title: "Puerta del frigorífico abierta",
    when: "La puerta del frigorífico está abierta",
    entities: () => [FRIDGE.sensors.door],
    check: (c) =>
      isOn(c.hass, FRIDGE.sensors.door)
        ? [
            {
              level: "warn",
              title: "Puerta del frigorífico abierta",
              room: "cocina",
              since: since(c, FRIDGE.sensors.door),
            },
          ]
        : [],
  },
  {
    id: "fridge-temp",
    group: "Cocina",
    levels: ["warn"],
    title: "Frigorífico demasiado caliente",
    when: "El frigorífico supera los 9°",
    entities: () => [FRIDGE.sensors.fridge],
    check: (c) => {
      const t = num(c.hass, FRIDGE.sensors.fridge);
      return t !== undefined && t > 9
        ? [{ level: "warn", title: `Frigorífico a ${t}°`, room: "cocina" }]
        : [];
    },
  },
  // ── Electrodomésticos ───────────────────────────────────────────────────
  {
    id: "dishwasher-supplies",
    group: "Electrodomésticos",
    levels: ["info"],
    title: "Lavavajillas: falta sal o abrillantador",
    when: "El lavavajillas avisa de que falta sal o abrillantador",
    entities: () => devicesOf("dishwasher").flatMap(({ dev }) => [dev.salt, dev.rinse]),
    check: (c) =>
      devicesOf("dishwasher").flatMap(({ room, dev }) =>
        (
          [
            [dev.salt, "sal"],
            [dev.rinse, "abrillantador"],
          ] as const
        )
          .filter(([id]) => ["on", "present", "true"].includes(st(c.hass, id)?.state ?? ""))
          .map(([, what]) => ({ level: "info" as const, title: `Lavavajillas: falta ${what}`, room })),
      ),
  },
  {
    id: "dishwasher-done",
    group: "Electrodomésticos",
    levels: ["info"],
    title: "Lavavajillas terminado",
    when: "El lavavajillas ha acabado el ciclo",
    entities: () => devicesOf("dishwasher").map(({ dev }) => dev.state),
    check: (c) =>
      devicesOf("dishwasher")
        .filter(({ dev }) => st(c.hass, dev.state)?.state?.toLowerCase() === "finished")
        .map(({ room, dev }) => ({
          level: "info" as const,
          title: "Lavavajillas terminado",
          room,
          since: since(c, dev.state),
        })),
  },
  {
    id: "washer-done",
    group: "Electrodomésticos",
    levels: ["info"],
    title: "Lavadora terminada",
    when: "La lavadora ha acabado y hay que tender la ropa",
    entities: () => devicesOf("washer").map(({ dev }) => dev.status),
    check: (c) =>
      devicesOf("washer")
        .filter(({ dev }) => st(c.hass, dev.status)?.state === "Terminada")
        .map(({ room, dev }) => ({
          level: "info" as const,
          title: "Lavadora terminada: tender la ropa",
          room,
          since: since(c, dev.running),
        })),
  },
  {
    id: "litter-full",
    group: "Electrodomésticos",
    levels: ["warn"],
    title: "Arenero: cubo lleno",
    when: "El cubo de residuos del arenero está lleno",
    entities: () => devicesOf("litter").map(({ dev }) => dev.full),
    check: (c) =>
      devicesOf("litter")
        .filter(({ dev }) => isOn(c.hass, dev.full))
        .map(({ room }) => ({ level: "warn" as const, title: "Arenero: cubo lleno", room })),
  },
  {
    id: "litter-clean",
    group: "Electrodomésticos",
    levels: ["info"],
    title: "Arenero: necesita limpieza",
    when: "El arenero pide limpieza (y el cubo no está lleno)",
    entities: () => devicesOf("litter").map(({ dev }) => dev.clean),
    check: (c) =>
      devicesOf("litter")
        .filter(({ dev }) => !isOn(c.hass, dev.full) && isOn(c.hass, dev.clean))
        .map(({ room }) => ({ level: "info" as const, title: "Arenero: necesita limpieza", room })),
  },
  // ── Robot de piscina (Beatbot Sora 30) ─────────────────────────────────
  {
    id: "poolrobot-error",
    group: "Piscina",
    levels: ["warn"],
    title: "Robot de piscina: error",
    when: "El robot de la piscina (Beatbot) informa de algún error: atascado, motor, batería baja, temperatura…",
    entities: () => devicesOf("poolrobot").flatMap(({ dev }) => [dev.error, dev.entity]),
    check: (c) =>
      devicesOf("poolrobot").flatMap(({ room, dev }) => {
        const errors = poolRobotErrors(c.hass, dev);
        return errors.length
          ? [
              {
                level: "warn" as const,
                title: `Robot de piscina: ${errors.length > 1 ? `${errors.length} errores` : "error"}`,
                detail: errors.join(" · "),
                room,
                since: since(c, dev.error),
              },
            ]
          : [];
      }),
  },
  {
    id: "poolrobot-done",
    group: "Piscina",
    levels: ["info"],
    title: "Robot de piscina: limpieza terminada",
    when: "El robot ha terminado de limpiar y todavía no está conectado a la base de carga (se apaga solo en cuanto se acopla y empieza a cargar)",
    entities: () => devicesOf("poolrobot").map(({ dev }) => dev.status),
    check: (c) =>
      devicesOf("poolrobot")
        .filter(({ dev }) => poolRobotFinished(c.hass, dev))
        .map(({ room, dev }) => ({
          level: "info" as const,
          title: "Robot de piscina: ha terminado de limpiar",
          detail: `${poolRobotStatusText(c.hass, dev)} · aún sin conectar a la base`,
          room,
          since: since(c, dev.status),
        })),
  },
  {
    id: "poolrobot-offline",
    group: "Piscina",
    levels: ["info"],
    title: "Robot de piscina sin conexión",
    when: "El robot de la piscina lleva más de 10 minutos sin conexión (Wi-Fi apagado, fuera del alcance o sin batería)",
    entities: () => devicesOf("poolrobot").map(({ dev }) => dev.online),
    check: (c) =>
      devicesOf("poolrobot")
        .filter(({ dev }) => poolRobotOffline(c.hass, dev))
        .map(({ room, dev }) => ({
          level: "info" as const,
          title: "Robot de piscina sin conexión",
          room,
          since: since(c, dev.online),
        })),
  },
  // ── Agua caliente (termo de ACS) ──────────────────────────────────────
  {
    id: "water-heater-error",
    group: "Agua caliente",
    levels: ["warn"],
    title: "Termo ACS: error",
    when: "El termo de agua caliente informa de algún error (Ariston NET)",
    entities: () => [WATER_HEATER.sensors.errors],
    check: (c) => {
      const errors = waterHeaterErrors(c.hass);
      return errors.length
        ? [
            {
              level: "warn",
              title: `Termo ACS: ${errors.length > 1 ? `${errors.length} errores` : "error"}`,
              detail: errors.slice(0, 2).join(", ") + (errors.length > 2 ? "…" : ""),
              room: "lavadero",
              since: since(c, WATER_HEATER.sensors.errors),
            },
          ]
        : [];
    },
  },
  {
    id: "water-heater-lockout",
    group: "Agua caliente",
    levels: ["warn"],
    title: "Termo ACS: bomba de calor bloqueada",
    when: "La bomba de calor del termo está en estado «lockout» (bloqueada)",
    entities: () => [WATER_HEATER.sensors.pump],
    check: (c) =>
      st(c.hass, WATER_HEATER.sensors.pump)?.state === "lockout"
        ? [
            {
              level: "warn",
              title: "Termo ACS: bomba de calor bloqueada",
              room: "lavadero",
              since: since(c, WATER_HEATER.sensors.pump),
            },
          ]
        : [],
  },
  {
    id: "water-heater-cold",
    group: "Agua caliente",
    levels: ["info"],
    title: "Termo ACS: agua sin calentar",
    when: `El agua no ha llegado a la temperatura objetivo del termo (ni ahora ni en las últimas ${WH_PEAK_HOURS} h se ha acercado a menos de ${WH_COLD_MARGIN} °C) y la bomba no está calentando`,
    entities: () => [WATER_HEATER.entity, WATER_HEATER.sensors.heating],
    check: (c) => {
      const cold = waterHeaterCold(c.hass);
      return cold
        ? [
            {
              level: "info",
              title: "Termo ACS: agua sin calentar",
              detail: `${Math.round(cold.now)} °C, máx. ${Math.round(cold.max)} °C de ${Math.round(cold.target)} °C`,
              room: "lavadero",
            },
          ]
        : [];
    },
  },
  {
    id: "water-heater-offline",
    group: "Agua caliente",
    levels: ["info"],
    title: "Termo ACS sin conexión",
    when: "El termo no responde en Ariston NET («unavailable»)",
    entities: () => [WATER_HEATER.entity],
    check: (c) =>
      st(c.hass, WATER_HEATER.entity)?.state === "unavailable"
        ? [
            {
              level: "info",
              title: "Termo ACS sin conexión",
              room: "lavadero",
              since: since(c, WATER_HEATER.entity),
            },
          ]
        : [],
  },
  // ── Meteorología ────────────────────────────────────────────────────────
  {
    id: "weather",
    group: "Meteorología",
    levels: ["info", "warn", "bad"],
    title: "Aviso meteorológico (AEMET)",
    when: "Un sensor de Meteoalarm está activo: amarillo = info, naranja = aviso, rojo = importante",
    entities: (c) => weatherSensorIds(c.hass, c.weather),
    check: (c) => weatherAlerts(c.hass, c.weather),
  },
  // ── Energía ─────────────────────────────────────────────────────────────
  {
    id: "battery-low",
    group: "Energía",
    levels: ["warn"],
    title: "Batería solar baja",
    when: "La batería de la casa baja del 15 %",
    entities: () => [ENERGY.sensors.soc],
    check: (c) => {
      const soc = num(c.hass, ENERGY.sensors.soc);
      return soc !== undefined && soc < 15
        ? [{ level: "warn", title: `Batería solar al ${Math.round(soc)} %`, room: "lavadero" }]
        : [];
    },
  },
  // ── Sistema ─────────────────────────────────────────────────────────────
  {
    id: "problem",
    group: "Sistema",
    levels: ["info", "warn"],
    title: "Avería de un dispositivo",
    when: "Un binary_sensor de clase «problem» está activo (frigorífico y Aidoo cuentan como aviso)",
    entities: (c) => problemSensors(c.hass),
    check: (c) =>
      problemSensors(c.hass)
        .filter((id) => isOn(c.hass, id))
        .map((id) => {
          const vacuum = id.includes(VACUUM_ID);
          // Del robot se cuenta el error real (el mismo que enseña su tarjeta)
          const detail = vacuum
            ? vacuumProblems(c.hass, VACUUM_LEAK.vacuum)
                .map((p) => p.text)
                .join(" · ")
            : undefined;
          return {
            level: id.includes("frigo") || id.includes("aidoo") ? ("warn" as const) : ("info" as const),
            title: vacuum ? "Robot aspirador: avería" : friendly(c.hass, id),
            detail: detail || undefined,
            room: id.includes("frigo") ? "cocina" : vacuum || id.includes("aidoo") ? "salon" : undefined,
            since: since(c, id),
          };
        }),
  },
  {
    id: "offline",
    group: "Sistema",
    levels: ["info"],
    title: "Dispositivos sin conexión",
    when: "Una luz o persiana del panel está «unavailable»",
    entities: () =>
      ROOMS_DEF.flatMap((r) => [...r.lights.map((l) => l.entity), ...r.covers.map((v) => v.entity)]),
    check: (c) => {
      const offline = [
        ...new Set(
          ROOMS_DEF.flatMap((r) => [
            ...r.lights.map((l) => l.entity),
            ...r.covers.map((v) => v.entity),
          ]).filter((id) => isUnavailable(st(c.hass, id))),
        ),
      ];
      return offline.length
        ? [
            {
              level: "info",
              title: `${offline.length} dispositivo${offline.length > 1 ? "s" : ""} sin conexión`,
              detail:
                offline
                  .map((id) => friendly(c.hass, id))
                  .slice(0, 3)
                  .join(", ") + (offline.length > 3 ? "…" : ""),
            },
          ]
        : [];
    },
  },
  // ── A pantalla completa (priority.ts) ───────────────────────────────────
  {
    id: "doorbell",
    group: "A pantalla completa",
    levels: ["warn"],
    title: "Llaman a la puerta",
    when: "Suena el timbre del portero: tarjeta a pantalla completa durante 30 s, hasta descartarla o hasta que se abra la puerta",
    fullscreen: true,
    entities: () => [DOORBELL.event, DOORBELL.ringing],
    check: (c) =>
      isOn(c.hass, DOORBELL.ringing)
        ? [
            {
              level: "warn",
              title: "Llaman a la puerta",
              room: DOORBELL.room,
              since: since(c, DOORBELL.ringing),
            },
          ]
        : [],
  },
  {
    id: "smoke",
    group: "A pantalla completa",
    levels: ["bad"],
    title: "Humo en la cocina",
    when: "El detector de humo de la cocina detecta humo: tarjeta a pantalla completa hasta descartarla (y aviso por Telegram en Alertas)",
    fullscreen: true,
    entities: () => [SMOKE.sensor],
    check: (c) =>
      isOn(c.hass, SMOKE.sensor)
        ? [
            {
              level: "bad",
              title: "Humo en la cocina",
              room: SMOKE.room,
              since: since(c, SMOKE.sensor),
            },
          ]
        : [],
  },
  {
    id: "vacuum-leak",
    group: "A pantalla completa",
    levels: ["bad"],
    title: "Fuga de agua en el limpiasuelos",
    when: "El sensor de la base del limpiasuelos está mojado: tarjeta a pantalla completa hasta descartarla",
    fullscreen: true,
    entities: () => [VACUUM_LEAK.sensor],
    check: (c) =>
      isOn(c.hass, VACUUM_LEAK.sensor)
        ? [
            {
              level: "bad",
              title: "Fuga de agua en el limpiasuelos",
              room: VACUUM_LEAK.room,
              since: since(c, VACUUM_LEAK.sensor),
            },
          ]
        : [],
  },
  {
    id: "laundry-leak",
    group: "A pantalla completa",
    levels: ["bad"],
    title: "Fuga de agua en el lavadero",
    when: "El sensor del lavadero (descalcificador y lavadora) está mojado: tarjeta a pantalla completa hasta descartarla",
    fullscreen: true,
    entities: () => [LAUNDRY_LEAK.sensor],
    check: (c) =>
      isOn(c.hass, LAUNDRY_LEAK.sensor)
        ? [
            {
              level: "bad",
              title: "Fuga de agua en el lavadero",
              room: LAUNDRY_LEAK.room,
              since: since(c, LAUNDRY_LEAK.sensor),
            },
          ]
        : [],
  },
  {
    id: "osmosis-leak",
    group: "A pantalla completa",
    levels: ["bad"],
    title: "Fuga de agua bajo el fregadero",
    when: "El sensor bajo el fregadero de la cocina (ósmosis) está mojado: tarjeta a pantalla completa hasta descartarla",
    fullscreen: true,
    entities: () => [OSMOSIS_LEAK.sensor],
    check: (c) =>
      isOn(c.hass, OSMOSIS_LEAK.sensor)
        ? [
            {
              level: "bad",
              title: "Fuga de agua bajo el fregadero",
              room: OSMOSIS_LEAK.room,
              since: since(c, OSMOSIS_LEAK.sensor),
            },
          ]
        : [],
  },
];

export interface RuleStatus {
  rule: AlertRule;
  /** Avisos activos de esta regla (vacío = no aplica ahora) */
  active: Alert[];
  /** Entidades que vigila */
  entities: string[];
}

/** Todas las reglas con su estado actual (hoja «Todos los avisos»). */
export function alertCatalog(
  hass: HomeAssistant | undefined,
  alarm?: string,
  weatherSensors?: string[],
): RuleStatus[] {
  if (!hass) return [];
  const c: AlertCtx = { hass, alarm, weather: weatherSensors };
  return ALERT_RULES.map((rule) => ({ rule, active: rule.check(c), entities: rule.entities(c) }));
}

const ORDER: Record<Level, number> = { bad: 0, warn: 1, info: 2 };

/** Avisos activos del panel de Avisos, del más grave al menos. */
export function computeAlerts(
  hass: HomeAssistant | undefined,
  alarm?: string,
  weatherSensors?: string[],
): Alert[] {
  if (!hass) return [];
  const c: AlertCtx = { hass, alarm, weather: weatherSensors };
  return ALERT_RULES.filter((r) => !r.fullscreen)
    .flatMap((r) => r.check(c))
    .sort((x, y) => ORDER[x.level] - ORDER[y.level]);
}

export function friendly(hass: HomeAssistant, id: string): string {
  const name = hass.states[id]?.attributes.friendly_name;
  return typeof name === "string" ? name : id;
}

export function roomName(id?: string): string | undefined {
  return id ? ROOM_BY_ID.get(id)?.name : undefined;
}
