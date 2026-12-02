/**
 * Refresco automático del dashboard.
 *  - Suave (cada 5 min y al volver a ser visible): vacía la caché de datos históricos, comprueba que el
 *    websocket sigue vivo (si no responde, recarga) y avisa a las vistas con `fv2-refresh` para que
 *    vuelvan a pedir sus gráficas y suscripciones.
 *  - Duro (cada 3 h): recarga la página para coger la última versión del dashboard (paneles Shelly).
 */
import { clearDataCache } from "./data";
import type { HomeAssistant } from "../types";

export const REFRESH_EVENT = "fv2-refresh";
const SOFT_MS = 5 * 60_000;
const HARD_MS = 3 * 60 * 60_000;
/** Si hay actividad reciente se retrasa la recarga dura para no cortar una interacción */
const IDLE_MS = 30_000;
const RETRY_MS = 15_000;

/** Arranca los temporizadores; devuelve la función que los para. */
export function startAutoRefresh(getHass: () => HomeAssistant | undefined): () => void {
  let lastActivity = Date.now();
  let lastSoft = Date.now();
  const touch = () => (lastActivity = Date.now());
  const activity = ["pointerdown", "keydown", "wheel"] as const;
  activity.forEach((ev) => window.addEventListener(ev, touch, { passive: true, capture: true }));

  const soft = async (): Promise<void> => {
    lastSoft = Date.now();
    const h = getHass();
    if (h) {
      try {
        // Un websocket colgado (típico en paneles de pared) deja los estados congelados sin avisar
        await Promise.race([
          h.callWS({ type: "ping" }),
          new Promise((_, rej) => window.setTimeout(() => rej(new Error("ping")), 8000)),
        ]);
      } catch {
        window.location.reload();
        return;
      }
    }
    clearDataCache();
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
  };

  const onVisible = () => {
    if (document.visibilityState === "visible" && Date.now() - lastSoft > 60_000) void soft();
  };
  document.addEventListener("visibilitychange", onVisible);
  const softTimer = window.setInterval(() => void soft(), SOFT_MS);

  let hardTimer = 0;
  const hard = () => {
    if (Date.now() - lastActivity < IDLE_MS) hardTimer = window.setTimeout(hard, RETRY_MS);
    else window.location.reload();
  };
  hardTimer = window.setTimeout(hard, HARD_MS);

  return () => {
    activity.forEach((ev) => window.removeEventListener(ev, touch, { capture: true }));
    document.removeEventListener("visibilitychange", onVisible);
    window.clearInterval(softTimer);
    window.clearTimeout(hardTimer);
  };
}
