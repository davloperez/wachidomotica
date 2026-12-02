/**
 * Alertas prioritarias: aparecen a pantalla completa, por encima de todo, hasta que se descartan.
 *
 * - **Timbre** del portero Fermax DuoX: la entidad `event.*_doorbell` cambia su estado (la hora del
 *   último timbrazo) cada vez que llaman; además `binary_sensor.*_doorbell_zero` está a `on` unos
 *   segundos. La alerta dura `RING_MS` o hasta que se descarta o se abre la puerta.
 * - **Humo** en la cocina: mientras el detector lo detecte (la primera alerta de la lista). Al descartarla no
 *   vuelve a salir hasta que el detector se despeje y vuelva a detectar humo.
 * - **Fuga de agua** en la base del limpiasuelos Dreame en el lavadero (descalcificador y lavadora) y bajo el fregadero de la cocina (ósmosis):
 *   mientras el sensor esté mojado. Al descartarla no vuelve a salir hasta que el sensor se seque y se
 *   moje otra vez.
 */
import type { HomeAssistant } from "../types";
import { st } from "./ha";

export const DOORBELL = {
  event: "event.jardin_norte_portero_automatico_exterior_duox_doorbell",
  ringing: "binary_sensor.jardin_norte_portero_automatico_exterior_duox_doorbell_zero",
  lock: "lock.jardin_norte_portero_automatico_exterior_duox_zero",
  /** Estancia donde está (para "ver en el plano") */
  room: "exterior",
};

export const VACUUM_LEAK = {
  sensor: "binary_sensor.sensor_agua_dreame_water_leak",
  vacuum: "vacuum.x60_pro_master",
  room: "salon",
};

export const LAUNDRY_LEAK = {
  sensor: "binary_sensor.sensor_agua_lavadero_water_leak",
  room: "lavadero",
};

export const OSMOSIS_LEAK = {
  sensor: "binary_sensor.sensor_agua_osmosis_water_leak",
  room: "cocina",
};

/**
 * Ayudante de Home Assistant que mantiene la alerta de fuga: lo activa la automatización al mojarse cualquier
 * sensor y sigue activo (LEDs WLED parpadeando) hasta 30 s después de que todos los sensores estén secos,
 * o hasta que se desactiva con el botón del aviso de Telegram o a mano.
 */
export const LEAK_ALERT_HELPER = "input_boolean.alerta_fuga_agua";

/** Dónde está cada sensor de fuga con alerta a pantalla completa (texto de la tarjeta y estancia a la que lleva). */
export const LEAK_PLACES: Record<string, { place: string; room: string }> = {
  [VACUUM_LEAK.sensor]: { place: "Sensor de la base del limpiasuelos (salón)", room: VACUUM_LEAK.room },
  [LAUNDRY_LEAK.sensor]: {
    place: "Sensor del lavadero (descalcificador y lavadora)",
    room: LAUNDRY_LEAK.room,
  },
  [OSMOSIS_LEAK.sensor]: {
    place: "Sensor bajo el fregadero de la cocina (ósmosis)",
    room: OSMOSIS_LEAK.room,
  },
};

/** Detector de humo de la cocina: mientras detecte humo (silenciar = interruptor de la sirena del propio detector). */
export const SMOKE = {
  sensor: "binary_sensor.sensor_humo_smoke",
  silence: "switch.sensor_humo_silence",
  room: "cocina",
};

/** Cuánto dura en pantalla la alerta del timbre si nadie la toca */
export const RING_MS = 30_000;

export type PriorityKind = "doorbell" | "leak" | "smoke";

export interface PriorityAlert {
  kind: PriorityKind;
  /** Identifica esta aparición concreta (para poder descartarla) */
  key: string;
  /** Momento en que empezó (ms) */
  since: number;
  /** Sensor que la dispara (alertas de fuga: hay más de uno) */
  sensor?: string;
}

const STORE = "fv2-dismissed-alerts";

/** Sigue el estado de las entidades y decide qué alertas están activas. */
export class PriorityWatcher {
  private lastEvent?: string;
  private ring?: { key: string; at: number; lock?: string };
  private dismissed = new Set<string>();

  constructor() {
    try {
      const v = JSON.parse(localStorage.getItem(STORE) ?? "[]") as string[];
      this.dismissed = new Set(v.slice(-20));
    } catch {
      /* sin almacenamiento */
    }
  }

  dismiss(key: string): void {
    this.dismissed.add(key);
    try {
      localStorage.setItem(STORE, JSON.stringify([...this.dismissed].slice(-20)));
    } catch {
      /* ignorar */
    }
  }

  update(hass: HomeAssistant | undefined, now = Date.now()): PriorityAlert[] {
    if (!hass) return [];
    const out: PriorityAlert[] = [];

    // Humo: va primero, es lo más grave
    const smoke = st(hass, SMOKE.sensor);
    if (smoke?.state === "on") {
      const key = `smoke:${smoke.last_changed}`;
      if (!this.dismissed.has(key))
        out.push({ kind: "smoke", key, since: Date.parse(smoke.last_changed) || now });
    }

    const lockMark = () => st(hass, DOORBELL.lock)?.last_changed;
    // Timbre: un cambio del evento (o el sensor a "on") arranca la alerta
    const ev = st(hass, DOORBELL.event)?.state;
    const valid = (s?: string) => !!s && Number.isFinite(Date.parse(s));
    if (valid(ev) && ev !== this.lastEvent) {
      const at = Date.parse(ev!);
      // Al cargar el panel solo cuenta si el timbrazo es de hace un momento
      if (this.lastEvent !== undefined || now - at < 45_000)
        this.ring = { key: `ring:${ev}`, at: Math.min(at, now), lock: lockMark() };
      this.lastEvent = ev;
    } else if (this.lastEvent === undefined) this.lastEvent = ev ?? "";
    const bin = st(hass, DOORBELL.ringing);
    if (bin?.state === "on" && (!this.ring || now - this.ring.at > 60_000))
      this.ring = { key: `ring:${bin.last_changed}`, at: now, lock: lockMark() };
    // Si la puerta se abre (desde aquí, el móvil o donde sea) la alerta sobra
    const lock = st(hass, DOORBELL.lock);
    if (
      this.ring &&
      lock &&
      lock.last_changed !== this.ring.lock &&
      ["unlocked", "unlocking", "open", "opening"].includes(lock.state)
    )
      this.dismissed.add(this.ring.key);
    if (this.ring && now - this.ring.at < RING_MS && !this.dismissed.has(this.ring.key))
      out.push({ kind: "doorbell", key: this.ring.key, since: this.ring.at });

    // Fugas: robot (limpiasuelos), lavadero y ósmosis
    for (const sensor of Object.keys(LEAK_PLACES)) {
      const leak = st(hass, sensor);
      if (leak?.state !== "on") continue;
      // El del robot conserva su clave de siempre para no reaparecer tras actualizar
      const key =
        sensor === VACUUM_LEAK.sensor ? `leak:${leak.last_changed}` : `leak:${sensor}:${leak.last_changed}`;
      if (!this.dismissed.has(key))
        out.push({ kind: "leak", key, since: Date.parse(leak.last_changed) || now, sensor });
    }
    return out;
  }
}
