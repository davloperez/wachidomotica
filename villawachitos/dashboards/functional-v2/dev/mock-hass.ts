import type { HassEntity, HomeAssistant } from "../src/types";
import { ENERGY, FRIDGE, POOL_ROBOT, ROOMS_DEF, WATER_HEATER, lampKind } from "../src/house/rooms";
import { PANELS } from "../src/lib/panels";

/**
 * `hass` simulado con todas las entidades del panel: luces al azar, persianas, energía,
 * clima, alarma y electrodomésticos. También responde a las estadísticas y al historial
 * con series inventadas para ver las gráficas sin Home Assistant.
 */
/** `?whcold`: termo con el agua sin calentar, para ver su aviso */
const WH_COLD = new URLSearchParams(location.search).has("whcold");
const now = () => new Date().toISOString();
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const entity = (
  entity_id: string,
  state: string,
  attributes: HassEntity["attributes"] = {},
  changed = now(),
): HassEntity => ({
  entity_id,
  state,
  attributes,
  last_changed: changed,
  last_updated: changed,
});

export function createMockHass(getDarkMode: () => boolean, onUpdate: (hass: HomeAssistant) => void): void {
  const states: Record<string, HassEntity> = {};
  const set = (id: string, state: string, attrs: HassEntity["attributes"] = {}, changed?: string) =>
    (states[id] = entity(id, state, attrs, changed));

  for (const r of ROOMS_DEF) {
    for (const l of r.lights) {
      // Enchufes manejados como luz (árbol de Navidad): solo encendido y apagado
      if (l.entity.startsWith("switch.")) {
        set(l.entity, "on", { friendly_name: `${r.name} ${l.name}`, device_class: "outlet" });
        continue;
      }
      const kind = lampKind(l.entity);
      const modes = kind === "strip" ? ["rgbw"] : kind === "lamp" ? ["color_temp", "hs"] : ["onoff"];
      const on = Math.random() < 0.35;
      set(l.entity, on ? "on" : "off", {
        friendly_name: `${r.name} ${l.name}`,
        supported_color_modes: modes,
        color_mode: on ? modes[modes.length - 1] : null,
        brightness: modes[0] === "onoff" ? null : Math.round(60 + Math.random() * 190),
        rgb_color: kind === "strip" ? [255, 170, 110] : [255, 200, 140],
        ...(kind === "strip"
          ? {
              effect_list: [
                "Solid",
                "Breathe",
                "Random Colors",
                "Dynamic",
                "Scan",
                "Pacifica",
                "Rainbow",
                "Candle",
              ],
              effect: "Solid",
            }
          : {}),
        ...(kind === "lamp"
          ? { min_color_temp_kelvin: 2700, max_color_temp_kelvin: 6500, color_temp_kelvin: 3000 }
          : {}),
      });
    }
    for (const c of r.covers) {
      const pos = [0, 40, 100][Math.floor(Math.random() * 3)];
      set(c.entity, pos === 0 ? "closed" : "open", {
        friendly_name: c.name,
        current_position: pos,
        supported_features: 15,
      });
    }
    for (const g of [r.blindsGroup, r.curtainsGroup])
      if (g?.entity)
        set(g.entity, "open", {
          friendly_name: g.name,
          current_position: 45,
          supported_features: 15,
        });
  }
  set("weather.forecast_casa", "partlycloudy", {
    temperature: 19,
    humidity: 62,
    wind_speed: 11,
    friendly_name: "Casa",
  });
  set(
    "alarm_control_panel.alarma_vivienda",
    "disarmed",
    {
      friendly_name: "Alarmo Alarma vivienda",
      supported_features: 46,
      code_format: null,
      code_arm_required: false,
    },
    ago(190),
  );
  set("input_boolean.alarma_modo_silencioso", "on", { friendly_name: "Alarma modo silencioso" });
  set("input_datetime.alarma_noche_conectar", "23:30:00", { has_time: true, has_date: false });
  set("input_datetime.alarma_noche_desconectar", "07:00:00", { has_time: true, has_date: false });
  set("climate.aidoo_28_cc_ff_82_82_6f", "cool", {
    friendly_name: "Climatizador",
    current_temperature: 24.5,
    temperature: 23,
    min_temp: 15,
    max_temp: 32,
    hvac_modes: ["heat_cool", "cool", "heat", "fan_only", "dry", "off"],
    fan_modes: ["auto", "low", "medium", "high"],
    fan_mode: "auto",
  });

  const e = ENERGY.sensors;
  const solar: Record<string, string> = {
    [e.pv]: "3.42",
    [e.soc]: "78",
    [e.battery]: "1.85",
    [e.load]: "0.94",
    [e.grid]: "-0.63",
    "sensor.contrato_electricidad_villawachitos_ultima_factura": "54.28",
    "sensor.contrato_electricidad_villawachitos_precio_energia": "0.0999",
    "sensor.contrato_electricidad_villawachitos_potencia_contratada": "4.5",
    "sensor.contrato_electricidad_villawachitos_precio_potencia_punta": "36.4",
    "sensor.contrato_electricidad_villawachitos_precio_potencia_valle": "36.4",
    "sensor.david_lopez_perez_daily_pv_generation": "21.6",
    "sensor.david_lopez_perez_home_consumption_today": "11.2",
    "sensor.david_lopez_perez_grid_export_today": "6.4",
    "sensor.david_lopez_perez_grid_import_today": "0.3",
    "sensor.david_lopez_perez_battery_stored_energy": "14.1",
    "sensor.david_lopez_perez_battery_total_capacity": "18.08",
    "sensor.david_lopez_perez_battery_charging_today": "11.7",
    "sensor.david_lopez_perez_battery_discharging_today": "10.9",
    "sensor.david_lopez_perez_lifetime_pv_generation": "283",
    "sensor.david_lopez_perez_home_consumption_total": "240",
    "sensor.david_lopez_perez_grid_export_total": "45.5",
    "sensor.david_lopez_perez_grid_import_total": "19.2",
    "sensor.david_lopez_perez_battery_discharging_total": "139.9",
    "sensor.david_lopez_perez_inverter_0080_internal_temperature": "46.2",
    "sensor.david_lopez_perez_inverter_0080_phase_a_voltage": "227.6",
    "sensor.david_lopez_perez_inverter_0080_grid_frequency": "50.02",
  };
  for (const [id, v] of Object.entries(solar)) set(id, v);
  set("binary_sensor.contrato_electricidad_villawachitos_ultima_factura_pagada", "on", {
    status: "PAID",
    amount: 54.28,
  });
  const f = FRIDGE.sensors;
  set(f.fridge, "4");
  set(f.fridgeTarget, "4");
  set(f.freezer, "-19");
  set(f.freezerTarget, "-18");
  set(f.door, "off");

  set("media_player.salon_tv_samsung_salon_85", "off", {
    friendly_name: "TV",
    source_list: ["TV", "HDMI 1", "Netflix"],
  });
  set("remote.salon_tv_samsung_salon_85", "off");
  // Sensores de luz de las Shelly (solo deciden el tema «auto» de cada panel)
  for (const p of Object.values(PANELS))
    if (p.lux) set(p.lux, String(Math.round(140 + Math.random() * 800)), { unit_of_measurement: "lx" });
  set("media_player.fire_tv_dormitorio", "unavailable");
  set("switch.t34_smart_plug_interruptor_1_2", "unavailable");
  set("binary_sensor.cam_exterior_este_motion_2", "on");
  // Mapa del Dreame X60 Pro Master (aún sin el Dormitorio 3)
  const robotRooms = [
    [1, "Baño 1"],
    [2, "Dormitorio 2"],
    [3, "Dormitorio 1"],
    [4, "Pasillo"],
    [5, "Baño 2"],
    [6, "Oficina 2"],
    [7, "Oficina 1"],
    [8, "Vestidor"],
    [9, "Salón"],
    [11, "Porche"],
    [12, "Cocina"],
    [13, "Entrada"],
    [14, "Lavadero"],
  ].map(([id, name]) => ({ id, name }));
  set("vacuum.x60_pro_master", "docked", {
    friendly_name: "X60 Pro Master",
    fan_speed: "standard",
    mop_pad: true,
    mop_pad_humidity: "Moist",
    cleaning_mode: "Sweeping and mopping",
    cleaning_sequence: [9, 12, 13, 14, 7, 6, 1, 3, 8, 2, 4, 5, 11],
    cleaning_time: 12,
    cleaned_area: 9,
    // Error de ejemplo, como el real del robot (para ver el banner de problema en su tarjeta y en el aviso)
    has_error: true,
    error: "Clean mop pad",
    faults: { "114": "Clean mop pad" },
    rooms: { "Mapa 1": robotRooms },
  });
  set("select.x60_pro_master_cleaning_route", "standard", {
    options: ["quick", "standard", "intensive", "deep"],
  });
  set("binary_sensor.x60_pro_master_problem", "on", {
    friendly_name: "X60 Pro Master Problema",
    device_class: "problem",
  });
  set("sensor.x60_pro_master_battery_level", "100");
  set("sensor.x60_pro_master_current_room", "Salón");
  set("sensor.x60_pro_master_cleaning_count", "174");
  set("sensor.x60_pro_master_total_cleaned_area", "7370");
  set("sensor.x60_pro_master_main_brush_left", "47");
  set("sensor.x60_pro_master_side_brush_left", "21");
  set("sensor.x60_pro_master_filter_left", "97");
  set("sensor.x60_pro_master_sensor_dirty_left", "93");
  {
    const t0 = Date.now();
    const at = (h: number) => Math.round((t0 - h * 3600_000) / 1000);
    const task = (h: number, min: number, m2: number, extra: Record<string, unknown> = {}) => ({
      timestamp: at(h),
      cleaning_time: `${min} min`,
      cleaned_area: `${m2} m²`,
      status: "Room cleaning",
      completed: true,
      mop_pad: "Installed",
      cleanup_method: "Default mode",
      pet: false,
      ...extra,
    });
    const pics: Record<string, string> = {};
    [3, 20, 40, 60, 90, 120, 150].forEach(
      (h, i) => (pics[`${i + 1}: tarea`] = `/dev/mock-map.svg?v=${at(h)}`),
    );
    set("camera.x60_pro_master_map", new Date().toISOString(), {
      entity_picture: `/dev/mock-map.svg?v=${Date.now()}`,
      cleaning_history_picture: pics,
    });
    set("sensor.x60_pro_master_cleaning_history", new Date().toISOString(), {
      a: task(3, 6, 7, { cleanup_method: "Cleangenius" }),
      b: task(20, 115, 87, {
        blocked_rooms: { "13": "Blocked by dynamic obstacle" },
        pet: true,
        status: "Cleaning",
      }),
      c: task(40, 38, 40, { completed: false, interrupt_reason: "Robot lifted" }),
      d: task(60, 6, 5, { mop_pad: "Not installed" }),
      e: task(90, 115, 83, { blocked_rooms: { "2": "Blocked by door", "4": "Blocked by door" } }),
      f: task(120, 12, 12, { status: "Zone cleaning" }),
      g: task(150, 29, 22),
    });
  }
  set("sensor.epson_et_5150_series", "idle");
  set("sensor.epson_et_5150_series_black_ink", "73", { unit_of_measurement: "%" });
  set("sensor.epson_et_5150_series_cyan_ink", "81", { unit_of_measurement: "%" });
  set("sensor.epson_et_5150_series_magenta_ink", "12", { unit_of_measurement: "%" });
  set("sensor.epson_et_5150_series_yellow_ink", "82", { unit_of_measurement: "%" });
  set(
    "binary_sensor.x60_pro_master_maintenance",
    "on",
    { device_class: "problem", friendly_name: "Robot: mantenimiento pendiente" },
    ago(600),
  );
  set("sensor.lavavajillas_estado_de_operacion", "run");
  set("sensor.lavavajillas_progreso_del_programa", "62");
  set(
    "sensor.lavavajillas_hora_de_finalizacion_del_programa",
    new Date(Date.now() + 48 * 60_000).toISOString(),
  );
  set("sensor.lavavajillas_puerta", "closed");
  set("sensor.lavavajillas_sal_casi_vacia", "off");
  set("sensor.lavavajillas_abrillantador_casi_vacio", "present");
  set("sensor.cocina_air_fryer_status", "bereit");
  set("sensor.cocina_air_fryer_temperature", "24");
  set("sensor.cocina_air_fryer_time_remaining", "0");
  set("switch.enchufe_lavadora", "on");
  set("sensor.enchufe_lavadora_power", "412");
  set("sensor.enchufe_lavadora_energy", "167.3", { unit_of_measurement: "kWh" });
  set("sensor.lavadora_estado", "Centrifugando");
  set("binary_sensor.lavadora_en_marcha", "on", { device_class: "running" });
  // Termo de ACS (Ariston NET)
  {
    const w = WATER_HEATER.sensors;
    set(WATER_HEATER.entity, "GREEN", {
      friendly_name: "Termo ACS",
      operation_list: ["GREEN", "COMFORT", "FAST", "AUTO", "GREEN_PLUS"],
      operation_mode: "GREEN",
      current_temperature: WH_COLD ? 31 : 46,
      temperature: 52,
      min_temp: 40,
      max_temp: 70,
    });
    set(w.heating, WH_COLD ? "off" : "on", {}, ago(35));
    set(w.pump, WH_COLD ? "idle" : "heating");
    set(w.errors, "0", { errors: [] });
    set(w.plant, "PROGRAM", { options: ["MANUAL", "PROGRAM"] });
    set(w.request, "52", { unit_of_measurement: "°C" });
    set(w.pumpKwh, "0.84", { unit_of_measurement: "kWh" });
    set(w.resistorKwh, "0.12", { unit_of_measurement: "kWh" });
    set(w.boost, "off");
    set(w.legionella, "on");
    set(w.holiday, "off");
    set(w.holidayEnd, "unknown");
  }
  set("sensor.lavadero_arenero_neakasa_m1_status", "idle");
  set("sensor.lavadero_arenero_neakasa_m1_visits_today", "7");
  set("sensor.lavadero_arenero_neakasa_m1_sand_level", "80");
  set("binary_sensor.lavadero_arenero_neakasa_m1_needs_cleaning", "off");
  set("binary_sensor.lavadero_arenero_neakasa_m1_waste_bucket_full", "off");
  set("switch.interruptor_ventilacion_forzada", "on");
  set("sensor.interruptor_ventilacion_forzada_power_a", "15");
  set("switch.esp_bano_2_luz_toallero_bano_2", "on");
  set("switch.bano_1_bano_1_luz_toallero_bano_1", "off");
  for (const n of [1, 2])
    set(`input_select.modo_de_toalleros_bano_${n}`, "Automático Invierno", {
      options: ["Automático Invierno", "Automático Verano"],
    });
  // Robot de piscina (Beatbot Sora 30): en la base, cargado (el botón «Piscina» de la barra recorre sus estados)
  const poolRobot = (status: string, error = "none") => {
    const docked = ["charging", "charge_done", "dock", "dock_done"].includes(status);
    const act = ["cleaning", "diving", "emerge"].includes(status)
      ? "cleaning"
      : ["return_trip", "goto_charge", "auto_dock"].includes(status)
        ? "returning"
        : docked
          ? "docked"
          : "idle";
    const cleaning = act === "cleaning";
    set(POOL_ROBOT.entity, error !== "none" ? "error" : act, {
      friendly_name: "Sora 30 Limpiador de piscina",
      supported_features: 4112,
    });
    set(POOL_ROBOT.status, status, { device_class: "enum", friendly_name: "Sora 30 Estado" });
    set(POOL_ROBOT.error, error, {
      device_class: "enum",
      friendly_name: "Sora 30 Error",
      ...(error !== "none" ? { [error]: true } : {}),
    });
    set(POOL_ROBOT.battery, cleaning ? "64" : docked ? "100" : "72", {
      unit_of_measurement: "%",
      device_class: "battery",
      friendly_name: "Sora 30 Bateria",
    });
    set(POOL_ROBOT.charging, status === "charging" ? "on" : "off", { device_class: "battery_charging" });
    set(POOL_ROBOT.online, "on", { device_class: "connectivity" });
  };
  poolRobot("charge_done");
  set(POOL_ROBOT.mode, "standard", { options: ["fast", "standard", "cec", "wall"] });
  const POOL_CYCLE: [string, string][] = [
    ["cleaning", "none"],
    ["clean_done", "none"],
    ["return_trip", "none"],
    ["charging", "none"],
    ["cleaning", "trapped"],
    ["charge_done", "none"],
  ];
  let poolStep = 0;
  window.addEventListener("fv2-dev-poolrobot", () => {
    const [status, error] = POOL_CYCLE[poolStep++ % POOL_CYCLE.length];
    poolRobot(status, error);
    emit();
  });
  set("switch.interruptor_depuradora", "on");
  set("sensor.interruptor_depuradora_power_a", "742");
  set("sensor.interruptor_depuradora_current_a", "3.31");
  set("sensor.interruptor_depuradora_voltage_a", "231");
  set("sensor.interruptor_depuradora_temperature", "27");
  set("sensor.interruptor_depuradora_energy", "532.9");
  set("schedule.horario_depuradora_de_piscina", "on", {
    friendly_name: "Horario depuradora de piscina",
    next_event: new Date(Date.now() + 40 * 60_000).toISOString(),
  });
  set("automation.encendido_y_apagado_automatico_de_depuradora_de_la_piscina", "on");
  set("binary_sensor.sensor_puerta_garaje_1_contact", "off", {}, ago(95));
  set("binary_sensor.sensor_puerta_garaje_2_contact", "on", {}, ago(4));
  set("binary_sensor.sensor_puerta_exterior_lavadero_contact", "off", {}, ago(30));
  set("lock.jardin_norte_portero_automatico_exterior_duox_zero", "locked");
  // Portero Fermax DuoX: el evento guarda la hora del último timbrazo
  set("event.jardin_norte_portero_automatico_exterior_duox_doorbell", ago(300), { event_type: "ring" });
  set("binary_sensor.jardin_norte_portero_automatico_exterior_duox_doorbell_zero", "off");
  // Detector de humo de la cocina (y su silenciador) y sensores de clima de oficinas y baño 2
  set("binary_sensor.sensor_humo_smoke", "off", { device_class: "smoke" }, ago(600));
  set("switch.sensor_humo_silence", "off");
  const climate = (id: string, t: string, h: string) => {
    set(`sensor.${id}_temperature`, t, { unit_of_measurement: "°C", device_class: "temperature" });
    set(`sensor.${id}_humidity`, h, { unit_of_measurement: "%", device_class: "humidity" });
  };
  climate("sensor_t_h_salon", "25.6", "46");
  climate("sensor_t_h_dormitorio_1", "24.9", "48");
  climate("sensor_t_h_dormitorio_2", "23.8", "50");
  climate("sensor_t_h_dormitorio_3", "23.2", "52");
  climate("sensor_t_h_oficina_1", "23.1", "47");
  climate("sensor_t_h_oficina_2", "21.6", "51");
  climate("sensor_t_h_m_i_bano_2", "22.8", "49");
  climate("sensor_t_h_m_i_bano_1", "24.5", "47");
  set("sensor.sensor_t_h_m_i_bano_1_illuminance", "12", {
    unit_of_measurement: "lx",
    device_class: "illuminance",
  });
  set("sensor.sensor_t_h_m_i_bano_2_illuminance", "168", {
    unit_of_measurement: "lx",
    device_class: "illuminance",
  });
  set("binary_sensor.sensor_t_h_m_i_bano_2_presence", "off", { device_class: "occupancy" }, ago(300));
  set("binary_sensor.sensor_t_h_m_i_bano_1_presence", "off", { device_class: "occupancy" }, ago(300));
  set("input_boolean.alerta_fuga_agua", "off", { friendly_name: "Alerta fuga agua" });
  for (const id of [
    "binary_sensor.sensor_agua_dreame_water_leak",
    "binary_sensor.sensor_agua_lavadero_water_leak",
    "binary_sensor.sensor_agua_osmosis_water_leak",
  ])
    set(id, "off", { device_class: "moisture" }, ago(600));
  for (const r of ROOMS_DEF)
    for (const d of r.devices) {
      if (d.type === "cameras")
        d.cameras.forEach((c, i) => {
          set(c.motion, i === 1 ? "on" : "off", {}, ago(3 + i * 17));
          if (c.person) set(c.person, i === 3 ? "on" : "off");
          if (c.cat) set(c.cat, i === 2 ? "on" : "off");
        });
      if (d.type === "cameras")
        d.cameras.forEach((c, i) => {
          if (c.camera)
            set(c.camera, i === 4 ? "unavailable" : "recording", { entity_picture: mockPicture(c.name, i) });
        });
      if (d.type === "lock")
        set("camera.jardin_norte_portero_automatico_exterior_duox_doorbell_camera", "idle", {
          entity_picture: mockPicture("Portero", 5),
        });
      if (d.type === "presence") {
        if (d.occupancy) set(d.occupancy, Math.random() < 0.5 ? "on" : "off", {}, ago(12));
        if (d.illuminance) set(d.illuminance, String(Math.round(Math.random() * 400)));
      }
    }

  const emit = () =>
    onUpdate({
      states: { ...states },
      connected: true,
      language: "es",
      themes: { darkMode: getDarkMode() },
      connection: {
        subscribeMessage: async (cb: (m: never) => void, msg: Record<string, unknown>) => {
          if (msg.type === "weather/subscribe_forecast")
            mockForecast(cb as never, msg.forecast_type as string);
          // Sin go2rtc en la simulación: el directo falla enseguida y el visor usa las imágenes
          if (msg.type === "camera/webrtc/offer")
            window.setTimeout(
              () =>
                (cb as (m: unknown) => void)({
                  type: "error",
                  message: "Directo no disponible en la simulación",
                }),
              300,
            );
          return async () => {};
        },
      },
      callWS: async <T>(msg: Record<string, unknown>) => mockWS(msg, states) as T,
      callService: async (domain, service, data) => {
        mockService(states, domain, service, data ?? {});
        emit();
      },
    });

  window.addEventListener("fv2-dev-refresh", emit);
  // Botones de la barra de desarrollo: timbre y fuga del robot
  window.addEventListener("fv2-dev-ring", () => {
    set("event.jardin_norte_portero_automatico_exterior_duox_doorbell", now(), { event_type: "ring" });
    set("binary_sensor.jardin_norte_portero_automatico_exterior_duox_doorbell_zero", "on");
    emit();
    setTimeout(() => {
      set("binary_sensor.jardin_norte_portero_automatico_exterior_duox_doorbell_zero", "off");
      emit();
    }, 30_000);
  });
  window.addEventListener("fv2-dev-leak", () => {
    const id = "binary_sensor.sensor_agua_dreame_water_leak";
    set(id, states[id]?.state === "on" ? "off" : "on", { device_class: "moisture" });
    // Como la automatización de HA: la alerta queda activa aunque el sensor se seque
    if (states[id]?.state === "on") set("input_boolean.alerta_fuga_agua", "on");
    emit();
  });
  window.addEventListener("fv2-dev-leak-laundry", () => {
    const id = "binary_sensor.sensor_agua_lavadero_water_leak";
    set(id, states[id]?.state === "on" ? "off" : "on", { device_class: "moisture" });
    // Como la automatización de HA: la alerta queda activa aunque el sensor se seque
    if (states[id]?.state === "on") set("input_boolean.alerta_fuga_agua", "on");
    emit();
  });
  window.addEventListener("fv2-dev-leak-osmosis", () => {
    const id = "binary_sensor.sensor_agua_osmosis_water_leak";
    set(id, states[id]?.state === "on" ? "off" : "on", { device_class: "moisture" });
    // Como la automatización de HA: la alerta queda activa aunque el sensor se seque
    if (states[id]?.state === "on") set("input_boolean.alerta_fuga_agua", "on");
    emit();
  });
  window.addEventListener("fv2-dev-smoke", () => {
    const id = "binary_sensor.sensor_humo_smoke";
    set(id, states[id]?.state === "on" ? "off" : "on", { device_class: "smoke" });
    emit();
  });
  // Sensores de luz de las Shelly: alterna entre de día y de noche (tema «auto» de los paneles)
  window.addEventListener("fv2-dev-lux", () => {
    const ids = Object.values(PANELS).flatMap((p) => (p.lux ? [p.lux] : []));
    const night = Number(states[ids[0]]?.state) >= 50;
    for (const id of ids)
      set(id, night ? "3" : String(Math.round(200 + Math.random() * 600)), { unit_of_measurement: "lx" });
    emit();
  });
  // Persianas y portero: el mock "mueve" la persiana unos segundos y vuelve a cerrar la puerta
  pending = (fn: () => void, ms: number) =>
    setTimeout(() => {
      fn();
      emit();
    }, ms);
  emit();
}

/** Estadísticas e historial inventados (curvas suaves y tramos de encendido). */
/** Previsión simulada (diaria o por horas) para la tarjeta de saludo. */
function mockForecast(cb: (m: { forecast: unknown[] }) => void, type: string): void {
  const conds = [
    "sunny",
    "partlycloudy",
    "cloudy",
    "rainy",
    "pouring",
    "lightning-rainy",
    "snowy",
    "fog",
    "windy",
  ];
  const hourly = type === "hourly";
  const start = new Date();
  start.setMinutes(0, 0, 0);
  // Por horas, como muchas integraciones: un dato cada 3 h (el resto lo estima la tarjeta)
  const forecast = Array.from({ length: hourly ? 16 : 7 }, (_, i) => {
    const d = new Date(start.getTime() + i * (hourly ? 3 * 3600_000 : 86_400_000));
    if (!hourly) d.setHours(0);
    const h = d.getHours();
    return {
      datetime: d.toISOString(),
      condition: hourly ? conds[Math.floor(i / 2) % conds.length] : conds[(i + 3) % conds.length],
      temperature: hourly ? Math.round(18 + 7 * Math.sin(((h - 8) / 24) * 2 * Math.PI)) : 24 - i,
      templow: hourly ? undefined : 13 - i,
      precipitation_probability: i % 3 === 1 ? 40 : 0,
    };
  });
  setTimeout(() => cb({ forecast }), 0);
}

/** Imagen de una cámara simulada (SVG en línea con su nombre y un degradado distinto). */
function mockPicture(name: string, i: number): string {
  const hue = (i * 53 + 190) % 360;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue} 35% 30%)"/>` +
    `<stop offset="1" stop-color="hsl(${hue + 40} 30% 14%)"/></linearGradient></defs>` +
    `<rect width="320" height="180" fill="url(#g)"/><text x="160" y="96" fill="#fff" font-size="20" font-family="sans-serif" text-anchor="middle">${name}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Menú de ejemplo (respuestas de `mealie.get_mealplan` y `mealie.get_recipe`), con fechas relativas a hoy. */
const MOCK_RECIPES: Record<string, Record<string, unknown>> = {
  "macarrones-con-queso": {
    recipe_id: "r1",
    name: "Macarrones con queso al estilo americano",
    slug: "macarrones-con-queso",
    image: "/dev/mock-meal.svg",
    description: "La mac and cheese clásica: pasta con salsa cremosa de cheddar, gratinada con parmesano.",
    total_time_seconds: 1800,
    prep_time_seconds: 900,
    perform_time_seconds: 900,
    recipe_servings: 4,
    original_url:
      "https://www.directoalpaladar.com/recetas-de-pasta/receta-de-macarrones-con-queso-al-estilo-americano",
    ingredients: [
      { display: "200 g Macarrones" },
      { display: "75 g Queso Parmesano" },
      { display: "100 g Queso Cheddar" },
      { display: "300 ml Leche entera" },
      { display: "1 sobre Maizena" },
      { display: "30 g Mantequilla" },
      { display: "Sal y pimienta al gusto" },
    ],
    instructions: [
      { text: "Cocer la pasta en agua con sal, un punto más dura que **al dente**." },
      {
        text: "Mientras, preparar la salsa con leche, maizena, mostaza, sal y pimienta; añadir la mantequilla y el cheddar.",
      },
      {
        text: "Mezclar con la pasta, cubrir con parmesano y hornear 15 minutos a 200 ºC; gratinar 3 minutos más.",
      },
    ],
    notes: [],
    extras: { video: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
  },
  "sandwich-mixto": {
    recipe_id: "r2",
    name: "Sándwich mixto perfecto",
    slug: "sandwich-mixto",
    image: "/dev/mock-meal.svg",
    description: "Las siete reglas para un bikini crujiente por fuera y fundente por dentro.",
    total_time_seconds: 900,
    recipe_servings: 1,
    ingredients: [
      { display: "2 rebanadas de pan de molde" },
      { display: "2 lonchas de jamón cocido" },
      { display: "2 lonchas de queso" },
    ],
    instructions: [{ text: "Montar el sándwich y dorarlo en la sartén por los dos lados." }],
    notes: [],
    extras: {},
  },
  "alitas-barbacoa": {
    recipe_id: "r3",
    name: "Alitas de pollo barbacoa al horno",
    slug: "alitas-barbacoa",
    image: "/dev/mock-meal.svg",
    description: "",
    total_time_seconds: 3900,
    recipe_servings: 4,
    ingredients: [{ display: "1 kg de alitas de pollo" }, { display: "4 cucharadas de salsa barbacoa" }],
    instructions: [{ text: "Marinar las alitas y hornear 35 minutos a 200 ºC." }],
    notes: [],
    extras: {},
  },
};

function mockMealie(service: string, data: Record<string, unknown>): unknown {
  if (service === "get_recipe") return { recipe: MOCK_RECIPES[data.recipe_id as string] };
  const day = (n: number) => {
    const d = new Date();
    d.setDate(d.getDate() + n);
    const p = (x: number) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  const e = (id: number, off: number, type: string, slug?: string, title?: string) => ({
    mealplan_id: id,
    mealplan_date: day(off),
    entry_type: type,
    title: title ?? null,
    description: null,
    recipe: slug ? MOCK_RECIPES[slug] : null,
  });
  const all = [
    e(1, 0, "lunch", "alitas-barbacoa"),
    e(2, 1, "lunch", "macarrones-con-queso"),
    e(3, 1, "dinner", "sandwich-mixto"),
    e(4, 2, "lunch", undefined, "Comemos fuera"),
    e(5, 3, "dinner", "sandwich-mixto"),
    e(6, -1, "lunch", "macarrones-con-queso"),
  ];
  const from = data.start_date as string;
  const to = data.end_date as string;
  return { mealplan: all.filter((x) => x.mealplan_date >= from && x.mealplan_date <= to) };
}

function mockWS(msg: Record<string, unknown>, states: Record<string, HassEntity>): unknown {
  if (msg.type === "call_service" && msg.domain === "mealie")
    return {
      response: mockMealie(msg.service as string, (msg.service_data ?? {}) as Record<string, unknown>),
    };
  const ids = (msg.statistic_ids ?? msg.entity_ids ?? []) as string[];
  const start = Date.parse(msg.start_time as string);
  const end = Date.now();
  const out: Record<string, unknown[]> = {};
  if (msg.type === "recorder/statistics_during_period") {
    const day = msg.period === "day";
    const step = day ? 86_400_000 : 3600_000;
    for (const id of ids) {
      const rows = [];
      for (let t = start, i = 0; t < end; t += step, i++) {
        const hour = new Date(t).getHours();
        const sun = Math.max(0, Math.sin(((hour - 7) / 12) * Math.PI));
        let v: number;
        if (day && id.includes("grid_import")) v = 2 + Math.random() * 12;
        else if (day) v = id.includes("pv") ? 18 + Math.random() * 10 : 9 + Math.random() * 6;
        else if (id.includes("state_of_charge")) v = 40 + 45 * sun + i * 0.3;
        else if (id.includes("grid_power"))
          v = sun > 0.2 ? 1.2 * sun : -(0.3 + 0.5 * Math.abs(Math.sin(i / 2)));
        else if (id.includes("pv")) v = 5.2 * sun;
        else if (id.includes("load_power")) v = 0.45 + 0.6 * Math.abs(Math.sin(i / 3));
        else if (id.includes("humedad")) v = 50 + 6 * Math.cos(i / 4);
        else if (id.includes("congelador")) v = -19 + Math.sin(i) * 0.8;
        else if (id.includes("refrigerador")) v = 4 + Math.sin(i / 2) * 0.6;
        else if (id.includes("power")) v = hour >= 10 && hour < 16 ? 740 : 0;
        else v = 21 + 3.5 * sun + Math.random() * 0.3;
        if (id.includes("_energy")) v = 1.2 + Math.random() * 0.8;
        // Lavadora: no todos los días hay colada
        if (id.includes("lavadora_energy")) v = Math.random() < 0.4 ? 0 : 0.6 + Math.random() * 0.7;
        if (id.includes("heating_pump_electricity")) v = 0.7 + Math.random() * 0.9;
        if (id.includes("resistor_electricity")) v = Math.random() < 0.6 ? 0 : Math.random() * 0.6;
        // Lavadora por horas: una colada esta mañana (kWh de cada hora)
        if (!day && id.includes("lavadora_energy"))
          v = hour >= 9 && hour < 11 ? 0.35 + Math.random() * 0.4 : 0.002;
        rows.push(day ? { start: t, state: v, change: v } : { start: t, mean: v, change: v });
      }
      out[id] = rows;
    }
    return out;
  }
  if (msg.type === "history/history_during_period") {
    for (const id of ids) {
      // Termo: temperatura del agua (baja con el uso y la bomba la recupera) y objetivo, en los atributos
      if (id.startsWith("water_heater.")) {
        const rows: { s: string; a: Record<string, unknown>; lu: number }[] = [];
        for (let t = start, i = 0; t < end; t += 20 * 60_000, i++) {
          const hour = new Date(t).getHours();
          const use = hour === 8 || hour === 21 ? 9 : 0;
          const temp = WH_COLD
            ? Math.round(34 + 3 * Math.sin(i / 7))
            : Math.round(48 + 4 * Math.sin(i / 7) - use);
          rows.push({ s: "GREEN", a: { current_temperature: temp, temperature: 52 }, lu: t / 1000 });
        }
        out[id] = rows;
        continue;
      }
      const rows: { s: string; lu: number }[] = [];
      const cover = id.startsWith("cover.");
      let t = start;
      let on = false;
      rows.push({ s: cover ? "closed" : "off", lu: t / 1000 });
      while (t < end) {
        t += (on ? 20 + Math.random() * 90 : 60 + Math.random() * 300) * 60_000;
        if (t >= end) break;
        on = !on;
        rows.push({ s: cover ? (on ? "open" : "closed") : on ? "on" : "off", lu: t / 1000 });
      }
      rows.push({ s: states[id]?.state ?? "off", lu: (end - 60_000) / 1000 });
      out[id] = rows;
    }
    return out;
  }
  if (msg.type === "schedule/list") {
    const day = [
      { from: "10:00:00", to: "11:00:00" },
      { from: "14:00:00", to: "15:00:00" },
    ];
    const week = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    return [{ id: "horario_depuradora_de_piscina", ...Object.fromEntries(week.map((d) => [d, day])) }];
  }
  throw new Error("mock");
}

let pending: (fn: () => void, ms: number) => void = () => {};

function mockService(
  states: Record<string, HassEntity>,
  domain: string,
  service: string,
  data: Record<string, unknown>,
): void {
  const ids = ([] as string[]).concat((data.entity_id as string | string[]) ?? []);
  for (const id of ids) {
    const st = states[id];
    if (!st) continue;
    const a = { ...st.attributes };
    let state = st.state;
    if (domain === "light" || domain === "switch") {
      state = service === "toggle" ? (state === "on" ? "off" : "on") : service === "turn_on" ? "on" : "off";
      if (typeof data.brightness_pct === "number")
        a.brightness = Math.round((data.brightness_pct / 100) * 255);
      if (typeof data.color_temp_kelvin === "number") a.color_temp_kelvin = data.color_temp_kelvin;
      if (Array.isArray(data.hs_color)) {
        a.hs_color = data.hs_color;
        a.rgb_color = hsl(data.hs_color[0] as number);
      }
      if (typeof data.effect === "string") a.effect = data.effect;
    }
    if (domain === "cover") {
      const pos =
        service === "open_cover"
          ? 100
          : service === "close_cover"
            ? 0
            : service === "set_cover_position"
              ? (data.position as number)
              : undefined;
      if (pos !== undefined) {
        const from = (a.current_position as number) ?? 0;
        state = pos > from ? "opening" : pos < from ? "closing" : state;
        pending(() => {
          states[id] = entity(id, pos === 0 ? "closed" : "open", {
            ...states[id].attributes,
            current_position: pos,
          });
        }, 5000);
      }
    }
    if (domain === "alarm_control_panel")
      state =
        service === "alarm_disarm"
          ? "disarmed"
          : service === "alarm_arm_night"
            ? "armed_night"
            : "armed_away";
    if (domain === "climate") {
      if (service === "set_temperature") a.temperature = data.temperature;
      if (service === "set_hvac_mode") state = String(data.hvac_mode);
      if (service === "set_fan_mode") a.fan_mode = data.fan_mode;
    }
    if (domain === "input_select") state = String(data.option);
    if (domain === "media_player") {
      if (service === "turn_off") state = "off";
      if (service === "volume_mute") a.is_volume_muted = data.is_volume_muted;
      if (service === "select_source") a.source = data.source;
    }
    if (domain === "remote")
      states["media_player.salon_tv_samsung_salon_85"] = entity(
        "media_player.salon_tv_samsung_salon_85",
        "on",
        { ...states["media_player.salon_tv_samsung_salon_85"].attributes, source: "TV", volume_level: 0.2 },
      );
    if (domain === "lock") {
      state = service === "unlock" ? "unlocked" : "locked";
      if (state === "unlocked")
        pending(() => (states[id] = entity(id, "locked", states[id].attributes)), 4000);
    }
    if (domain === "vacuum" || domain === "dreame_vacuum") {
      if (service === "set_fan_speed") a.fan_speed = data.fan_speed;
      else if (service === "vacuum_set_cleaning_sequence") a.cleaning_sequence = data.cleaning_sequence;
      else if (service === "start" || service === "vacuum_clean_segment") state = "cleaning";
      else if (service === "pause") state = "paused";
      else state = service === "stop" ? "idle" : "returning";
    }
    states[id] = entity(id, state, a);
  }
}

function hsl(h: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (0.62 - 0.45 * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}
