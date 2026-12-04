import { ROOM_BY_ID } from "../house/rooms";

/** Vista general de la casa (pestaña «Casa»). El resto de vistas son los `id` de `house/rooms.ts`. */
export const HOME = "home";

export interface PanelDef {
  /** Vista con la que arranca y a la que vuelve por inactividad: `HOME` o el `id` de una estancia. */
  view: string;
  /**
   * Sensor de luz (lux) del propio panel. Con el tema en «auto», decide claro u oscuro (ver
   * `LuxTheme` en `lib/theme.ts`). Sin él, «auto» sigue el modo oscuro de Home Assistant.
   */
  lux?: string;
}

/**
 * Dashboards de Home Assistant que cargan esta tarjeta.
 *
 * Todos usan la misma tarjeta (`custom:functional-v2`, mismo bundle y misma configuración, ver
 * `deploy.json`); solo cambia la vista con la que arrancan (y a la que vuelven tras
 * `idle_return_seconds` sin tocar la pantalla) y el sensor de luz del que sale el tema. Así cada panel
 * de pared muestra su estancia, pero desde él se puede ver y controlar el resto de la casa.
 *
 * Clave = `url_path` del dashboard (primer tramo de la URL: `/<url_path>/…`).
 * Un dashboard que no esté en la lista arranca en `HOME` y sin sensor de luz.
 */
export const PANELS: Record<string, PanelDef> = {
  // Casa General (dashboard por defecto de HA; móviles y ordenadores) → Casa
  "functional-v2": { view: HOME },
  // Shelly X2i Oficina 1 → Oficina 1
  "shelly-x2i-oficina-1": {
    view: "oficina_1",
    lux: "sensor.oficina_1_shellywalldisplay_oficina1_iluminancia",
  },
  // Shelly X2i Oficina 2 → Oficina 2
  "shelly-x2i-oficina-2": {
    view: "oficina_2",
    lux: "sensor.oficina_2_shellywalldisplay_oficina2_iluminancia",
  },
  // Shelly Cocina → Cocina
  "shelly-cocina": { view: "cocina", lux: "sensor.cocina_shelly_cocina_iluminancia" },
  // Shelly Salón Este → Salón
  "shelly-salon-este": { view: "salon", lux: "sensor.shellywalldisplay_0205030bbdd8_iluminancia" },
  // Shelly Baño 1 → Baño 1
  "shelly-bano-1": { view: "bano_1", lux: "sensor.bano_1_shelly_bano_1_iluminancia" },
  // Shelly Baño 2 → Baño 2
  "shelly-bano-2": { view: "bano_2", lux: "sensor.bano_2_shelly_bano_2_iluminancia" },
  // Shelly Dormitorio 1 → Dormitorio 1
  "shelly-dormitorio-1": { view: "dormitorio_1", lux: "sensor.dormitorio_1_shelly_dormitorio_1_iluminancia" },
  // Shelly Dormitorio 2 → Dormitorio 2
  "shelly-dormitorio-2": { view: "dormitorio_2", lux: "sensor.dormitorio_2_shelly_dormitorio_2_iluminancia" },
  // Shelly Dormitorio 3 → Dormitorio 3
  "shelly-dormitorio-3": { view: "dormitorio_3", lux: "sensor.dormitorio_3_shelly_dormitorio_3_iluminancia" },
};

/**
 * Botón de HA que apaga la pantalla del Shelly Wall Display de cada estancia (`id` de `house/rooms.ts`).
 * La cabecera de la estancia muestra con él el botón «Apagar pantalla». Las estancias sin panel no salen.
 */
export const SCREEN_OFF: Record<string, string> = {
  salon: "button.shellywalldisplay_0205030bbdd8_apagar_la_pantalla",
  cocina: "button.cocina_shelly_cocina_apagar_la_pantalla",
  oficina_1: "button.oficina_1_shellywalldisplay_oficina1_apagar_la_pantalla",
  oficina_2: "button.oficina_2_shellywalldisplay_oficina2_apagar_la_pantalla",
  bano_1: "button.bano_1_shelly_bano_1_apagar_la_pantalla",
  bano_2: "button.bano_2_shelly_bano_2_apagar_la_pantalla",
  dormitorio_1: "button.dormitorio_1_shelly_dormitorio_1_apagar_la_pantalla",
  dormitorio_2: "button.dormitorio_2_shelly_dormitorio_2_apagar_la_pantalla",
  dormitorio_3: "button.dormitorio_3_shelly_dormitorio_3_apagar_la_pantalla",
};

/**
 * Panel según la URL actual. En desarrollo (o para probar) `?panel=<url_path>` simula estar en ese
 * dashboard, p. ej. `/dev/index.html?mock&panel=shelly-x2i-oficina-1`.
 */
export function currentPanel(loc: Location = window.location): PanelDef {
  const key =
    new URLSearchParams(loc.search).get("panel") ?? loc.pathname.split("/").filter(Boolean)[0] ?? "";
  const p = PANELS[key];
  if (!p) return { view: HOME };
  return p.view === HOME || ROOM_BY_ID.has(p.view) ? p : { ...p, view: HOME };
}
