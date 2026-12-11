/**
 * Refresco automático del dashboard.
 *  - Suave (cada 5 min y al volver a ser visible): vacía la caché de datos históricos, comprueba que el
 *    websocket sigue vivo (si no responde, recarga) y avisa a las vistas con `fv2-refresh` para que
 *    vuelvan a pedir sus gráficas y suscripciones.
 *  - Duro (cada 3 h): recarga la página para coger la última versión del dashboard (paneles Shelly).
 *  - Nunca se recarga con Home Assistant caído (p. ej. durante un reinicio): el navegador del panel
 *    mostraría su pantalla de error y no se recuperaría solo. Antes de recargar se espera a que HA
 *    responda bien (`reloadWhenReady`).
 */
import { clearDataCache } from "./data";
import type { HomeAssistant } from "../types";

export const REFRESH_EVENT = "fv2-refresh";
const SOFT_MS = 5 * 60_000;
const HARD_MS = 3 * 60 * 60_000;
/** Si hay actividad reciente se retrasa la recarga dura para no cortar una interacción */
const IDLE_MS = 30_000;
const RETRY_MS = 15_000;
/** Espera entre sondeos de HA mientras está caído, y comprobaciones OK seguidas antes de recargar */
const PROBE_RETRY_MS = 5_000;
const PROBE_TIMEOUT_MS = 5_000;
const PROBE_CONFIRM_MS = 3_000;
const PROBE_OKS = 2;

const sleep = (ms: number) => new Promise<void>((res) => window.setTimeout(res, ms));

/** ¿Responde HA ahora mismo? Pide esta misma página y la API (401 sin token también vale: está viva). */
async function haIsUp(): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), PROBE_TIMEOUT_MS);
  try {
    const opts: RequestInit = { cache: "no-store", signal: ctrl.signal };
    const page = await fetch(location.pathname + location.search, opts);
    if (!page.ok) return false;
    const api = await fetch("/api/", opts);
    return api.ok || api.status === 401;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

let reloading = false;

/**
 * Recarga la página solo cuando HA está activo y estable (varias comprobaciones seguidas). Si está caído
 * o arrancando, sigue esperando sin tocar la página: así nunca se llega a la pantalla de error del navegador.
 */
export async function reloadWhenReady(): Promise<void> {
  if (reloading) return;
  reloading = true;
  try {
    let oks = 0;
    while (oks < PROBE_OKS) {
      if (await haIsUp()) {
        oks++;
        if (oks < PROBE_OKS) await sleep(PROBE_CONFIRM_MS);
      } else {
        oks = 0;
        await sleep(PROBE_RETRY_MS);
      }
    }
    window.location.reload();
  } finally {
    reloading = false;
  }
}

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
        void reloadWhenReady();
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
    else void reloadWhenReady();
  };
  hardTimer = window.setTimeout(hard, HARD_MS);

  return () => {
    activity.forEach((ev) => window.removeEventListener(ev, touch, { capture: true }));
    document.removeEventListener("visibilitychange", onVisible);
    window.clearInterval(softTimer);
    window.clearTimeout(hardTimer);
  };
}
