/**
 * Panel lateral izquierdo de eventos dinámicos: pequeñas tarjetas que aparecen solas mientras dura algo
 * (de momento, una puerta del garaje abierta) y que se pueden cerrar.
 *
 * Cerrar una tarjeta solo la oculta en ese dispositivo (en memoria, no se guarda) hasta que el evento termina:
 * cuando vuelve a ocurrir, reaparece.
 */
import type { HomeAssistant } from "../types";
import { GATES } from "../plan/house-plan";
import { isOn, st, relTime } from "./ha";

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
}

/** Cámara del garaje (la misma que en la capa Seguridad) */
const GARAGE_CAMERA = {
  camera: "camera.cam_garaje",
  person: "binary_sensor.cam_garaje_person_occupancy",
  cat: "binary_sensor.cam_garaje_cat_occupancy",
};

function garage(hass: HomeAssistant | undefined): SideEvent | undefined {
  const open = GATES.filter((g) => isOn(hass, g.entity));
  if (!open.length) return undefined;
  const names = open.map((g) => (g.entity.includes("garaje_1") ? "Garaje 1" : "Garaje 2"));
  const since = open
    .map((g) => st(hass, g.entity)?.last_changed)
    .filter((t): t is string => !!t)
    .sort()[0];
  return {
    key: "garage",
    title: open.length > 1 ? "Puertas del garaje" : `Puerta ${names[0].toLowerCase()}`,
    subtitle: since ? `Abierta ${relTime(since)}` : "Abierta",
    ...GARAGE_CAMERA,
  };
}

export class SideEventWatcher {
  private dismissed = new Set<string>();

  /** Eventos activos que no se han cerrado. Un evento que termina se «olvida» y puede volver a salir. */
  update(hass: HomeAssistant | undefined): SideEvent[] {
    const active = [garage(hass)].filter((e): e is SideEvent => !!e);
    for (const k of this.dismissed) if (!active.some((e) => e.key === k)) this.dismissed.delete(k);
    return active.filter((e) => !this.dismissed.has(e.key));
  }

  dismiss(key: string): void {
    this.dismissed.add(key);
  }
}
