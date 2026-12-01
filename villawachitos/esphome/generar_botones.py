#!/usr/bin/env python3
# Genera generado/botones-<dispositivo>.yaml a partir de botones.yaml (fuente de la verdad).
# Cada dispositivo incluye su fichero generado como paquete:
#   packages:
#     botones: !include generado/botones-esp-cocina.yaml
# Uso: venv/bin/python generar_botones.py        (genera)
#      venv/bin/python generar_botones.py --check (falla si algo está desactualizado)

import sys
import textwrap
import unicodedata
from pathlib import Path
from string import Template

import yaml

AQUI = Path(__file__).resolve().parent
FUENTE = AQUI / "botones.yaml"
SALIDA = AQUI / "generado"

# Tiempos de los gestos
MANTENER_MS = 450  # pulsación más larga que esto = mantener (regular)
HUECO_MS = 400  # tras soltar, espera esto por si llega otro clic antes de decidir el gesto
PASO_MS = 200  # cada cuánto se envía un nuevo brillo mientras se regula
INVERTIR_MS = 5000  # volver a mantener antes de esto invierte la dirección

CABECERA = """\
# GENERADO por generar_botones.py a partir de botones.yaml. NO EDITAR A MANO.
# Dispositivo: $fichero.yaml
"""

LUZ = """\
sensor:
  - platform: homeassistant
    id: ${L}_brillo
    entity_id: ${luz}
    attribute: brightness
    internal: true

binary_sensor:
  - platform: homeassistant
    id: ${L}_encendida
    entity_id: ${luz}
    internal: true
"""

BOTON = """\
globals:
  - id: ${B}_clics
    type: int
    initial_value: '0'
  - id: ${B}_manteniendo
    type: bool
    initial_value: 'false'
  - id: ${B}_dir
    type: int
    initial_value: '1'
  - id: ${B}_objetivo
    type: int
    initial_value: '50'
  - id: ${B}_siguiente
    type: int
    initial_value: '-1'
  - id: ${B}_ultima_regulacion
    type: uint32_t
    initial_value: '0'
  - id: ${B}_hay_ultima
    type: bool
    initial_value: 'false'

binary_sensor:
  # Botón ${n} → ${luz}
  - platform: gpio
    pin:
      number: ${pin}
      mode:
        input: true
        pulldown: true
    id: ${B}
    name: "${nombre_boton}"
    filters:
      - delayed_on: 20ms
      - delayed_off: 20ms
    on_press:
      - script.stop: ${B}_hueco
      - script.execute: ${B}_mantener
    on_release:
      - script.stop: ${B}_mantener
      - if:
          condition:
            lambda: 'return id(${B}_manteniendo);'
          then:
            - globals.set:
                id: ${B}_manteniendo
                value: 'false'
            - if:
                condition:
                  script.is_running: ${B}_regular
                then:
                  - lambda: |-
                      id(${B}_ultima_regulacion) = millis();
                      id(${B}_hay_ultima) = true;
                  - script.stop: ${B}_regular
          else:
            - lambda: 'id(${B}_clics) += 1;'
            - script.execute: ${B}_hueco

script:
  # Pulsación larga: pasado ${mantener_ms} ms con el botón aún pulsado, empieza a regular.
  - id: ${B}_mantener
    mode: restart
    then:
      - delay: ${mantener_ms}ms
      - if:
          condition:
            binary_sensor.is_on: ${B}
          then:
            - globals.set:
                id: ${B}_manteniendo
                value: 'true'
            - globals.set:
                id: ${B}_clics
                value: '0'
${accion_mantener}
  # Tras soltar un clic, espera ${hueco_ms} ms por si llega otro; luego decide el gesto por nº de clics.
  - id: ${B}_hueco
    mode: restart
    then:
      - delay: ${hueco_ms}ms
      - if:
          condition:
            lambda: 'return id(${B}_clics) == 1;'
          then:
            - globals.set:
                id: ${B}_hay_ultima
                value: 'false'
${accion_clic}
      - if:
          condition:
            lambda: 'return id(${B}_clics) == 2;'
          then:
            - globals.set:
                id: ${B}_hay_ultima
                value: 'false'
            - homeassistant.event:
                event: esphome.jung_double_click
                data:
                  device: ${dispositivo}
                  button: button_${n}
                  gesture: double_click
                  light: ${luz}
${accion_cinco_clics}
      - globals.set:
          id: ${B}_clics
          value: '0'

  # Elige la dirección de la regulación:
  #   luz apagada → enciende al 1 % y sube
  #   menos de ${invertir_ms} ms desde la última regulación → invierte la dirección
  #   si no → sube si está por debajo del 50 %, baja si está por encima
  - id: ${B}_empezar_regulacion
    mode: restart
    then:
      - lambda: |-
          const uint32_t ahora = millis();
          const bool encendida = id(${L}_encendida).has_state() && id(${L}_encendida).state;
          const float brillo = id(${L}_brillo).state;
          if (!encendida) {
            id(${B}_dir) = 1;
            id(${B}_objetivo) = 0;  // el primer paso enciende al 1 %
          } else if (id(${B}_hay_ultima) && (ahora - id(${B}_ultima_regulacion)) < ${invertir_ms}) {
            // Se sigue desde el último objetivo enviado (más fiable que el estado de HA)
            id(${B}_dir) = -id(${B}_dir);
          } else {
            const int pct = std::isnan(brillo) ? 50 : (int) roundf(brillo * 100.0f / 255.0f);
            id(${B}_objetivo) = std::max(1, std::min(100, pct));
            id(${B}_dir) = id(${B}_objetivo) < 50 ? 1 : -1;
          }
      - script.execute: ${B}_regular

  # Envía brillos absolutos cada ${paso_ms} ms mientras se mantiene pulsado. Pasos de ~25 %
  # (finos abajo, rápidos arriba). Nunca baja del 1 %: regulando, la luz no se apaga.
  - id: ${B}_regular
    mode: restart
    then:
      - while:
          condition:
            binary_sensor.is_on: ${B}
          then:
            - lambda: |-
                const int t = id(${B}_objetivo);
                int n = -1;  // -1 = ya en el límite, no se envía nada
                if (id(${B}_dir) > 0) {
                  if (t < 100) n = std::min(100, std::max(t + 1, (int) roundf(t * 1.25f)));
                } else {
                  if (t > 1) n = std::max(1, std::min(t - 1, (int) roundf(t / 1.25f)));
                }
                id(${B}_siguiente) = n;
            - if:
                condition:
                  lambda: 'return id(${B}_siguiente) > 0;'
                then:
                  - lambda: 'id(${B}_objetivo) = id(${B}_siguiente);'
                  - homeassistant.event:
                      event: esphome.jung_dim
                      data:
                        device: ${dispositivo}
                        button: button_${n}
                        gesture: dim
                        light: ${luz}
                        brightness_pct: !lambda 'return std::to_string(id(${B}_objetivo));'
            - delay: ${paso_ms}ms
"""

EVENTO_CLIC = """\
            - homeassistant.event:
                event: esphome.jung_single_click
                data:
                  device: ${dispositivo}
                  button: button_${n}
                  gesture: single_click
                  light: ${luz}"""


def sangrar(texto: str, espacios: int) -> str:
    return "\n".join((" " * espacios + l) if l else l for l in texto.splitlines())


def slug(texto: str) -> str:
    sin_tildes = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return "".join(c if c.isalnum() else "_" for c in sin_tildes.lower()).strip("_")


def generar_boton(dispositivo: str, nombre: str, n: int, cfg: dict) -> str:
    for clave in ("pin", "luz"):
        if clave not in cfg:
            sys.exit(f"botones.yaml: falta '{clave}' en el botón {n} de {dispositivo}")
    luz = cfg["luz"]
    if not luz.startswith("light."):
        sys.exit(f"botones.yaml: '{luz}' no es una entidad light.*")
    B = f"boton_{n}_jung_{slug(nombre)}"
    v = {
        "B": B,
        "L": slug(luz),
        "n": n,
        "pin": cfg["pin"],
        "luz": luz,
        "nombre_boton": f"Botón {n} Jung {nombre}",
        "dispositivo": slug(nombre),
        "mantener_ms": MANTENER_MS,
        "hueco_ms": HUECO_MS,
        "paso_ms": PASO_MS,
        "invertir_ms": INVERTIR_MS,
    }
    clic = Template(EVENTO_CLIC).substitute(v)
    regular = f"            - script.execute: {B}_empezar_regulacion"
    rele = cfg.get("rele")
    if rele:
        # Con el relé apagado la luz no tiene corriente: clic o mantener encienden el relé.
        def si_rele_apagado(si_no: str) -> str:
            return (
                "            - if:\n"
                "                condition:\n"
                f"                  switch.is_off: {rele}\n"
                "                then:\n"
                f"                  - switch.turn_on: {rele}\n"
                "                else:\n" + sangrar(textwrap.dedent(si_no), 18)
            )

        v["accion_mantener"] = si_rele_apagado(regular)
        v["accion_clic"] = si_rele_apagado(clic)
        v["accion_cinco_clics"] = (
            "      - if:\n"
            "          condition:\n"
            f"            lambda: 'return id({B}_clics) == 5;'\n"
            "          then:\n"
            f"            - switch.toggle: {rele}"
        )
    else:
        v["accion_mantener"] = regular
        v["accion_clic"] = clic
        v["accion_cinco_clics"] = ""
    return Template(BOTON).substitute(v)


def fusionar(trozos: list[str]) -> str:
    """Agrupa por sección (globals, sensor, binary_sensor, script) los trozos de YAML."""
    secciones: dict[str, list[str]] = {}
    for trozo in trozos:
        actual = None
        for linea in trozo.splitlines():
            if linea and not linea.startswith(" ") and linea.endswith(":"):
                actual = linea[:-1]
                secciones.setdefault(actual, [])
            elif actual is not None:
                secciones[actual].append(linea)
    orden = ["globals", "sensor", "binary_sensor", "script"]
    partes = []
    for s in orden + [s for s in secciones if s not in orden]:
        if s in secciones:
            cuerpo = "\n".join(secciones[s]).strip("\n")
            partes.append(f"{s}:\n{cuerpo}\n")
    return "\n".join(partes)


def generar() -> dict[Path, str]:
    datos = yaml.safe_load(FUENTE.read_text())
    resultado = {}
    for dispositivo, cfg in datos.items():
        fichero = AQUI / f"{dispositivo}.yaml"
        if not fichero.exists():
            sys.exit(f"botones.yaml: no existe {fichero.name}")
        nombre = cfg["nombre"]
        trozos = []
        luces = set()
        for n, b in sorted(cfg["botones"].items()):
            trozos.append(generar_boton(dispositivo, nombre, int(n), b))
            if b["luz"] not in luces:
                luces.add(b["luz"])
                trozos.append(Template(LUZ).substitute(L=slug(b["luz"]), luz=b["luz"]))
        destino = SALIDA / f"botones-{dispositivo}.yaml"
        resultado[destino] = Template(CABECERA).substitute(fichero=dispositivo) + "\n" + fusionar(trozos)
        include = f"generado/{destino.name}"
        if include not in fichero.read_text():
            print(f"AVISO: {fichero.name} no incluye {include} en sus packages", file=sys.stderr)
    return resultado


def main() -> None:
    check = "--check" in sys.argv
    resultado = generar()
    sobrantes = [p for p in SALIDA.glob("botones-*.yaml") if p not in resultado] if SALIDA.exists() else []
    if check:
        mal = [p.name for p, t in resultado.items() if not p.exists() or p.read_text() != t]
        mal += [p.name for p in sobrantes]
        if mal:
            sys.exit("Desactualizado (ejecuta generar_botones.py): " + ", ".join(mal))
        return
    SALIDA.mkdir(exist_ok=True)
    for p in sobrantes:
        p.unlink()
        print(f"borrado {p.relative_to(AQUI)}")
    for p, texto in resultado.items():
        if not p.exists() or p.read_text() != texto:
            p.write_text(texto)
            print(f"generado {p.relative_to(AQUI)}")


if __name__ == "__main__":
    main()
