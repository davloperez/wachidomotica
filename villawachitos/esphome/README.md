# ESPHome

Firmware de los ESP32 de la casa. Cada `esp-*.yaml` marcado con `# @esphome-device` es un dispositivo físico.

| Fichero | Contenido |
| --- | --- |
| `common.yaml` | Configuración común (placa, API, OTA, logger, web server) |
| `persiana-base.yaml` | Persiana `time_based`: relés, posición guardada, receptor ESP-NOW y scripts de los botones |
| `persiana-oficina-base.yaml`, `persiana-dormitorio-base.yaml` | Luces y botones compartidos de esas persianas |
| `espnow_recv.h` / `espnow_includes.h` | Código C del receptor (persianas) y emisor (`controller.yaml`) ESP-NOW |
| `antirrebote.yaml` | Filtros de los botones que conmutan un relé directamente (ver abajo) |
| `botones.yaml` | **Fuente de la verdad** de qué botón Jung maneja qué luz regulable (ver abajo) |
| `generar_botones.py` → `generado/` | Genera, desde `botones.yaml`, el paquete de botones de cada dispositivo. No editar `generado/` a mano |
| `controller.yaml` | Mando ESP-NOW con pantalla OLED que manda subir/bajar a las persianas (`device_id` 0–7) |
| `v2/www.js` | Interfaz web local que sirve el `web_server` de cada dispositivo |
| `secrets.yaml` | `wifi_ssid`, `wifi_password`, `api_encryption_key` (no se sube a git) |

## Entorno

ESPHome se instala en `venv/` (no se sube a git). Para crearlo o actualizarlo usa la tarea de VSCode
_ESPHome: crear/actualizar entorno Python_, o:

```bash
rm -rf venv && python3 -m venv venv && venv/bin/pip install --upgrade pip esphome
```

Si el sistema cambia de versión de Python, el `venv` deja de funcionar: hay que recrearlo.

## Uso

Desde VSCode, con las tareas _ESPHome: …_ (compilar/subir/logs del archivo abierto, o todos). Desde terminal:

```bash
venv/bin/esphome run esp-cocina.yaml
```

```bash
PATH="$PWD/venv/bin:$PATH" ./run_all.sh compile
```

```bash
PATH="$PWD/venv/bin:$PATH" ./run_all.sh upload
```

## Botones de relé directo

Los botones que encienden o apagan un relé en el propio ESP32, sin pasar por Home Assistant, actúan al pulsar y
usan los filtros de `antirrebote.yaml`: una pulsación accidental doble o triple cuenta como una sola. Para
encender y apagar a propósito hay que soltar el botón al menos 0,4 s entre pulsaciones.

## Botones de luces regulables

Los botones Jung que manejan luces regulables (brillo o temperatura de color) se declaran en `botones.yaml`.
`generar_botones.py` genera, a partir de él, `generado/botones-<dispositivo>.yaml`, y cada dispositivo lo
incluye como paquete. Las tareas _compilar_ de VSCode y `run_all.sh` lo ejecutan solas; a mano:

```bash
venv/bin/python generar_botones.py
```

Gestos (los decide el ESP, que contando clics no confunde unos con otros):

| Gesto | Qué hace |
| --- | --- |
| Clic | Encender/apagar (lo que haga la automatización de HA de esa luz) |
| Doble clic | Modo alternativo (relax, ambiente, rojo…, según la automatización) |
| Mantener (> 0,45 s) | Regula el brillo de forma continua mientras se mantiene |
| 5 clics | Solo si la luz va tras un relé (`rele:`): conmuta el relé |

Al mantener, el ESP elige la dirección: si la luz está apagada la enciende al 1 % y sube; si hace menos de 5 s
que se soltó, invierte la dirección; si no, sube por debajo del 50 % y baja por encima. Envía a HA brillos
absolutos cada 200 ms, con pasos de ~25 % (finos abajo y rápidos arriba), y **nunca baja del 1 %**: regulando,
la luz no se apaga. Si la luz va tras un relé apagado, clic o mantener encienden el relé.

El ESP envía los eventos `esphome.jung_single_click`, `esphome.jung_double_click` y `esphome.jung_dim`
(`brightness_pct`), todos con `light: <entidad>`. Cada luz tiene en HA una automatización que se dispara por
su `light`: así, cambiar la luz de un botón es solo editar `botones.yaml` y reflashear.

