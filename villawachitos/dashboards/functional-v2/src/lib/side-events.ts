/**
 * Panel lateral izquierdo de eventos dinámicos: pequeñas tarjetas que aparecen solas mientras dura algo y que
 * se pueden cerrar. Hoy hay dos motivos, y los dos enseñan la cámara afectada:
 *   - una puerta del garaje abierta → cámara del garaje;
 *   - la alarma puesta y una persona detectada en una cámara exterior → esa cámara.
 *
 * Al terminar el motivo la tarjeta no se quita de golpe: el vídeo sigue `HOLD_MS` más.
 * Cerrar una tarjeta solo la oculta en ese dispositivo (en memoria, no se guarda) hasta que el evento termina
 * del todo (pasada la espera): cuando vuelve a ocurrir, reaparece.
 */
import type { HomeAssistant } from "../types";
import { GATES } from "../plan/house-plan";
import { allCameras } from "./cameras";
import { isOn, st, relTime } from "./ha";
import { ALARM } from "../house/layers";

export interface SideEvent {
  /** Identifica el evento para recordar que se cerró */
  key: string;
  title: string;
  /** Línea pequeña bajo el título */
  subtitle: string;
  /** Cámara que se muestra en la tarjeta */
  camera: string;
  /** Sensores de persona / gato de esa cámara, para marcar el borde */
  person?: string;
  cat?: string;
  /** `person`: borde rojo (persona con la alarma puesta). Por defecto, ámbar */
  tone?: "person";
}

/** Cuánto sigue el vídeo en pantalla después de que termine el motivo */
export const HOLD_MS = 10_000;
/** Máximo de tarjetas a la vez (si hay más, salen las más recientes) */
const MAX_CARDS = 3;
const GARAGE_CAMERA = "camera.cam_garaje";

/** Alarma puesta (también mientras salta o espera a la clave), no «armando» ni desactivada */
function alarmOn(hass: HomeAssistant | undefined): boolean {
  const s = st(hass, ALARM)?.state ?? "";
  return s.startsWith("armed_") || s === "pending" || s === "triggered";
}

/** Eventos que están ocurriendo ahora mismo, uno por cámara; `hold` se rellena al mantenerlos tras terminar */
function current(hass: HomeAssistant | undefined): SideEvent[] {
  const out: SideEvent[] = [];
  const open = GATES.filter((g) => isOn(hass, g.entity));
  const alarm = alarmOn(hass);
  for (const c of allCameras()) {
    if (!c.person) continue;
    const base = { camera: c.entity, person: c.person, cat: c.cat };
    if (c.entity === GARAGE_CAMERA && open.length) {
      const names = open.map((g) => (g.entity.includes("garaje_1") ? "garaje 1" : "garaje 2"));
      const since = open
        .map((g) => st(hass, g.entity)?.last_changed)
        .filter((t): t is string => !!t)
        .sort()[0];
      out.push({
        ...base,
        key: c.entity,
        title: open.length > 1 ? "Puertas del garaje" : `Puerta ${names[0]}`,
        subtitle: since ? `Abierta ${relTime(since)}` : "Abierta",
      });
    } else if (alarm && isOn(hass, c.person)) {
      out.push({
        ...base,
        key: c.entity,
        title: `Persona · ${c.name}`,
        subtitle: "Alarma puesta",
        tone: "person",
      });
    }
  }
  return out;
}

interface Seen {
  /** Cuándo apareció */
  start: number;
  /** Última vez que seguía ocurriendo */
  last: number;
  event: SideEvent;
}

export class SideEventWatcher {
  private seen = new Map<string, Seen>();
  private dismissed = new Set<string>();

  /** Eventos activos, o terminados hace menos de `HOLD_MS`, que no se han cerrado (los más nuevos primero). */
  update(hass: HomeAssistant | undefined, now = Date.now()): SideEvent[] {
    for (const e of current(hass)) {
      const prev = this.seen.get(e.key);
      this.seen.set(e.key, {
        start: prev && now - prev.last <= HOLD_MS ? prev.start : now,
        last: now,
        event: e,
      });
    }
    const out: { s: Seen; e: SideEvent }[] = [];
    for (const [key, s] of this.seen) {
      if (now - s.last > HOLD_MS) {
        // Terminó del todo: se olvida y, si se había cerrado, vuelve a poder salir
        this.seen.delete(key);
        this.dismissed.delete(key);
        continue;
      }
      if (this.dismissed.has(key)) continue;
      const holding = s.last !== now;
      out.push({
        s,
        e: holding ? { ...s.event, subtitle: "Ya no se detecta · se cierra en unos segundos" } : s.event,
      });
    }
    return out
      .sort((a, b) => b.s.start - a.s.start)
      .slice(0, MAX_CARDS)
      .map((x) => x.e);
  }

  /** Milisegundos hasta que caduque la espera de algún evento ya terminado (para volver a evaluar sin esperar a HA) */
  nextExpiry(now = Date.now()): number | undefined {
    let min: number | undefined;
    for (const s of this.seen.values()) {
      if (s.last === now) continue;
      const left = s.last + HOLD_MS - now;
      if (min === undefined || left < min) min = left;
    }
    return min;
  }

  dismiss(key: string): void {
    this.dismissed.add(key);
  }
}
