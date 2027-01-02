# Functional v2

Panel de pared **ligero** para pantallas pequeñas y verticales de poca
potencia, como las **Shelly Wall Display X2i** de la casa. Estancias, capas, tarjetas y controles
con colores tranquilos (lino, salvia, terracota y ámbar), pero:

- **Sin 3D**: en lugar de la maqueta hay un **plano 2D** navegable (sin three.js; el bundle pasa de ~1 MB + texturas
  a ~350 KB, casi todo tipografías).
- **Sin transparencias ni desenfoques**: todas las tarjetas, barras y paneles son de color opaco (los tonos suaves
  ya van mezclados sobre el color de la tarjeta).
- **Animaciones baratas**: solo `transform` y `opacity` (las anima la GPU sin repintar). Nada de sombras animadas,
  degradados en movimiento ni filtros.
- **Letra grande**: nada por debajo de 13 px y botones de al menos 44 px.
- Respeta «reducir movimiento» del sistema (se paran todas las animaciones).

Tema claro, oscuro o auto (botón «Tema» al final de la barra inferior). En **auto**, cada panel Shelly usa su
**sensor de luz**: por debajo de 50 lx pasa a oscuro y por encima de 70 lx a claro (entre medias se queda como
está), y solo cambia si la lectura se mantiene 90 s, para que una sombra o alguien delante no lo hagan parpadear. Los
sensores miden sobre todo luz natural (de noche marcan casi 0 aunque haya luces), así que de día queda claro y al
anochecer oscuro. Sin sensor (Casa General en móviles u ordenador) o si el sensor no responde, auto sigue el modo
oscuro de Home Assistant. Elegir claro u oscuro con el botón manda sobre el sensor (se recuerda en cada pantalla).
Los umbrales están en [`src/lib/theme.ts`](src/lib/theme.ts).

## Dashboards, vista por defecto y sensor de luz

La misma tarjeta (mismo código y misma configuración) se publica en varios dashboards de Home Assistant. Todos
muestran la casa entera, pero cada uno **arranca en la estancia donde está el panel** y vuelve a ella (con su
encuadre del plano) tras `idle_return_seconds` sin tocar la pantalla, y en tema auto usa **su sensor de luz**:

| Dashboard (URL)                                           | Vista por defecto | Tema auto según                                           |
| --------------------------------------------------------- | ----------------- | --------------------------------------------------------- |
| **Casa General** (`/functional-v2`, el de HA por defecto) | Casa              | Modo oscuro de HA                                         |
| Shelly X2i Oficina 1 (`/shelly-x2i-oficina-1`)            | Oficina 1         | `sensor.oficina_1_shellywalldisplay_oficina1_iluminancia` |
| Shelly X2i Oficina 2 (`/shelly-x2i-oficina-2`)            | Oficina 2         | `sensor.oficina_2_shellywalldisplay_oficina2_iluminancia` |
| Shelly Cocina (`/shelly-cocina`)                          | Cocina            | `sensor.cocina_shelly_cocina_iluminancia`                 |
| Shelly Salón Este (`/shelly-salon-este`)                  | Salón             | `sensor.shellywalldisplay_0205030bbdd8_iluminancia`       |
| Shelly Baño 1 (`/shelly-bano-1`)                          | Baño 1            | `sensor.bano_1_shelly_bano_1_iluminancia`                 |
| Shelly Baño 2 (`/shelly-bano-2`)                          | Baño 2            | `sensor.bano_2_shelly_bano_2_iluminancia`                 |
| Shelly Dormitorio 1 (`/shelly-dormitorio-1`)              | Dormitorio 1      | `sensor.dormitorio_1_shelly_dormitorio_1_iluminancia`     |
| Shelly Dormitorio 2 (`/shelly-dormitorio-2`)              | Dormitorio 2      | `sensor.dormitorio_2_shelly_dormitorio_2_iluminancia`     |
| Shelly Dormitorio 3 (`/shelly-dormitorio-3`)              | Dormitorio 3      | `sensor.dormitorio_3_shelly_dormitorio_3_iluminancia`     |

La lista está en [`src/lib/panels.ts`](src/lib/panels.ts) (`PANELS`) y los dashboards a publicar en
[`deploy.json`](deploy.json) (`dashboards`). Un dashboard nuevo se añade en los dos sitios. En desarrollo,
`?panel=<url>` simula estar en ese dashboard (p. ej. `?mock&panel=shelly-x2i-oficina-1`); con `?mock`, el botón
**Luz** de la barra de desarrollo alterna los sensores entre día y noche.

## Disposición

- **Pantalla vertical** (la de las Shelly): arriba el plano (algo más de media pantalla), debajo las tarjetas de la
  vista actual y abajo del todo la barra de estancias. Al deslizar sobre las tarjetas el plano se va hacia arriba y
  queda toda la pantalla para ellas.
- **Pantalla apaisada y ancha** (≥ 900 px): el plano a la izquierda y las tarjetas a la derecha.
- Las tarjetas se reparten en una o dos columnas según el ancho disponible.

## Plano 2D

Se dibuja a partir del plano de la casa
([`src/plan/house-plan.ts`](src/plan/house-plan.ts)): parcela, césped, pavimentos, porche,
piscina, suelos de cada estancia, muros con sus puertas y ventanas, muebles, valla y portones
([`src/plan/geometry.ts`](src/plan/geometry.ts), [`src/plan/floor-plan.ts`](src/plan/floor-plan.ts)).

- **Navegable**: arrastrar para moverlo, pellizcar (o rueda del ratón) para el zoom, **doble toque** para acercar
  (con mucho zoom, el doble toque vuelve al encuadre) (sin botones de zoom).
- **Encuadre automático**: vista general = casa y piscina; estancia = la estancia con algo de alrededor; exterior =
  toda la parcela; capa = todo lo que tiene marcador.
- **Tocar una estancia** del plano lleva a su vista; la estancia elegida se marca con un borde discontinuo.
- **Estancias con luz encendida**: el suelo se tiñe de ámbar; la piscina se ilumina con su luz.
- Los marcadores mantienen su tamaño al hacer zoom. Con poco zoom solo se ve el icono de cada estancia (y cuántas
  luces tiene encendidas); al acercarse aparece el nombre.
- Todo el dibujo es una sola capa que se mueve con un `transform`: moverlo o hacer zoom no repinta nada.

### Qué se ve en cada vista

| Vista    | Marcadores                                                                                                                                                                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Casa     | Acceso de cada estancia, luces encendidas (punto que late), lo que está en marcha, persianas moviéndose y avisos. Tocar uno lleva a su estancia                                                                                                                   |
| Estancia | Todas sus luces (tocar enciende/apaga, mantener pulsado abre el detalle; las tiras WLED se encienden en modo Ambiente) y todos sus dispositivos, persianas y sensores. Solo se rotula lo encendido o con aviso; tocar un marcador lleva a su tarjeta y la resalta |
| Capa     | Todo lo de la capa en la casa (con muchos elementos, puntos más pequeños y, de lejos, solo se rotula lo activo)                                                                                                                                                   |

### Apagar la pantalla del panel

En la cabecera de cada estancia que tiene un Shelly Wall Display (todas las de la tabla de paneles), arriba a la
derecha, el botón **Apagar pantalla** (icono de monitor tachado) apaga la pantalla de ese Shelly (`button.*_apagar_la_pantalla`,
ver `SCREEN_OFF` en `src/lib/panels.ts`). Funciona desde cualquier dashboard. El encendido automático de las
pantallas (automación de HA según `schedule.horario_pantallas_shelly`) se hace **1 hora después** de que empiece el horario.

### Tiras WLED

Las tres tiras WLED (cortineros del salón, oficina 1 y oficina 2) no llevan deslizador de intensidad sino cuatro
presets: **Ambiente** (blanco cálido sólido al 30 %), **Aurora** (efecto Pacifica, verdes y azules), **Cálido**
(sólido rojo-naranja con muy poco blanco) y **Máximo** (blanco brillante al 100 %). Tocar la tira en el plano o su
mosaico estando apagada la enciende en Ambiente. El icono de ajustes abre el detalle, que ofrece los efectos
Solid, Random Colors, Dynamic, Scan, Pacifica y Rainbow, además de intensidad, un deslizador de **calidez del blanco**
(2200–6500 K) y el selector de color. Como la tira solo tiene un canal blanco, la calidez se simula: el blanco queda al
máximo y se mezcla ámbar (más cálido) o azul (más frío) con los canales RGB.

### Deslizadores y scroll en la pantalla táctil

Para que al hacer scroll con el dedo no se mueva nada sin querer, los deslizadores (intensidad, temperatura y tono de
las luces, intervalo de dosificación) **no responden a un simple toque ni a un arrastre vertical**. Para cambiarlos hay
que agarrar el pomo y arrastrar en horizontal, o mantener pulsado ~0,3 s sobre la barra (el pomo crece al activarse).
Con ratón funcionan como siempre. Las persianas y cortinas no llevan deslizador: tienen los botones de abrir, parar y
cerrar y los de posición rápida 0, 25, 50, 75 y 100 %. En el **Salón**, cada tarjeta lleva arriba una fila de grupo
(«Todas las persianas», el grupo `cover.persianas_salon` de HA, y «Todas las cortinas», el cover de plantilla `cover.cortinas_salon`
que mueve las dos cortinas con 1 s de diferencia y muestra la apertura media) con los mismos botones y posiciones; debajo siguen las individuales.

### Animaciones de lo que está activo

| Qué                                                                 | Animación                                     |
| ------------------------------------------------------------------- | --------------------------------------------- |
| Luz encendida                                                       | Su color y un anillo que se expande           |
| Persiana subiendo / bajando                                         | El icono sube o baja                          |
| Lavadora, depuradora, ventilación                                   | El icono gira                                 |
| Lavavajillas                                                        | Se balancea                                   |
| Robot aspirador limpiando, toallero encendido                       | Sube y baja                                   |
| Robot de piscina limpiando                                          | Se balancea de lado a lado (y, en su tarjeta, va y viene por una franja de «piscina») |
| Robot de piscina con error / que ha terminado y no está en la base  | Tiembla / late, en ámbar                      |
| TV, enchufes, presencia, cámaras con persona o gato, freidora…      | Late suavemente                               |
| Termo ACS con la bomba de calor en marcha                           | Late suavemente                               |
| Instalación fotovoltaica mientras se consume de la red              | Late suavemente (también en la vista general) |
| Persona en cámara, sensor con agua, puerta abierta, portero sonando | Tiembla, en ámbar                             |
| Termo ACS con error o con la bomba bloqueada                        | Tiembla (y su icono pasa a uno de alerta)     |

## Lavadora

La tarjeta de la lavadora es solo informativa (no se puede apagar su enchufe desde el dashboard): muestra el estado,
la potencia y desde cuándo está en marcha. Mientras funciona, un ojo de buey con la ropa girando dentro (más deprisa al
centrifugar). Debajo, una gráfica baja con el consumo de cada una de las últimas 24 horas en Wh (diferencia horaria de
`sensor.enchufe_lavadora_energy`) y el total en kWh.

## Ventilación forzada

Un solo extractor (`switch.interruptor_ventilacion_forzada`) ventila a la vez el **Lavadero**, el **Baño 1** y el
**Baño 2**, así que su tarjeta y su marcador salen en las tres estancias (y tres veces en la capa Energía). Encenderla o
apagarla desde cualquiera de ellas la cambia en todas; la tarjeta lo recuerda con la nota «Lavadero, baño 1 y baño 2 a
la vez». En el modo «Editar» cada estancia mueve su propio marcador (`…@bano_1`, `…@bano_2`).

Se gobierna con la automatización de HA «Encendido y apagado automático de ventilación forzada»: se enciende al
detectar presencia en cualquiera de los dos baños o si la humedad de uno de ellos supera el 75 % durante 30 s. Está
encendida un mínimo de 5 min; sigue mientras haya alguien (tope 2 h) y después hasta que la humedad de ambos baños baje
del 65 % (tope 40 min más). Además se enciende 30 min si lleva 8 h sin encenderse.

## Árbol de Navidad

El enchufe inteligente del árbol (`switch.t34_smart_plug_interruptor_1`) está en el **Salón** como una luz más, en la
esquina sureste del plano y con icono de abeto: se enciende y apaga desde su mosaico, su marcador, el interruptor
general de la estancia, las escenas (es una lámpara: entra en Relax y Noche) y los botones de apagar de la casa y de la
capa Luces. Solo tiene encendido y apagado (sin intensidad ni ajustes). El panel llama a `switch.*` para él
(`callLights` en `src/lib/ha.ts`), así que cualquier otra luz que sea un enchufe se añade igual en `rooms.ts`.

## Robot de piscina

El robot de la piscina (Beatbot Sora 30, integración **Beatbot** — `ha_beatbot`, instalada a mano desde el Marketplace) es
un electrodoméstico más: tarjeta en la estancia **Jardín y piscina**, en la capa **Electrodomésticos**, y marcador en la
esquina noreste de la piscina (`POOL_ROBOT` en `src/plan/house-plan.ts` guarda sus entidades y su sitio). La tarjeta
muestra el estado y la batería y el **modo de trabajo** (Rápido, Estándar, Bajo consumo, Paredes). No tiene botones de _Limpiar_, _Pausar_ ni _A la base_: el Sora 30 no los tiene, aunque la integración anuncie «volver a la base». Su lógica está en
`src/lib/poolrobot.ts`:

- **Limpiando** (estados `cleaning`, `diving`, `emerge`, `chase_light`, `self_cleaning`): el marcador se balancea y la
  tarjeta enseña un robotito que va y viene por una franja de piscina.
- **Errores**: se leen de los atributos del sensor _Error_ y se traducen (`POOL_ROBOT_ERROR_ES`). Con error el marcador
  tiembla en ámbar, la tarjeta muestra un banner y sale el aviso _Robot de piscina: error_.
- **Ha terminado de limpiar**: mientras el estado sea `clean_done`, `return_trip`, `goto_charge`, `auto_dock` o
  `finish_connect` (terminó y todavía no está conectado a la base de carga), el marcador late en ámbar y sale el aviso
  _Robot de piscina: ha terminado de limpiar_. **Se apaga solo** en cuanto pasa a `charging`, `charge_done`, `dock` o
  `dock_done`. Como la integración no guarda historial, un robot parado fuera de la base en `standby` o `sleep` no
  genera este aviso.

**Avisos** (grupo _Piscina_ de «Todos los avisos»): _Robot de piscina: error_ (aviso, con el texto del error), _limpieza
terminada_ (info) y _sin conexión_ (info, solo si lleva más de 10 minutos: la nube de Beatbot se corta unos segundos varias veces al día). En `?mock`, el botón **Piscina** de la barra de desarrollo recorre estos
estados.

## Termo ACS

El termo de agua caliente (Ariston Velis NuosSplit, integración **Ariston NET**, `water_heater.lavadero_termo_acs`)
tiene tarjeta propia en el **Lavadero** (capas Energía y Electrodomésticos) y marcador en la esquina suroeste del
lavadero. Sus entidades están en `WATER_HEATER` (`src/plan/house-plan.ts`). La tarjeta muestra:

- **Errores** del termo (lista del atributo `errors` del contador), arriba y en rojo.
- **Temperatura objetivo** con − / + y la temperatura actual del agua; **modo** (Green, Green+, Comfort, Fast, Auto).
- Lo que **pide la programación** ahora, el **consumo de hoy** (bomba de calor + resistencia) y el selector de
  **programación** (Horario / Manual) y el **Boost**.
- Si la bomba está en marcha, si el antilegionela está activo y el modo vacaciones (con su fecha de fin).
- Gráficas: **temperatura del agua y objetivo** de las últimas 24 h (del historial del `water_heater`, que no tiene
  estadísticas), **bomba de calor en marcha hoy** y **consumo de los últimos 7 días** (bomba y resistencia).

**Avisos** (grupo _Agua caliente_ de «Todos los avisos»): _Termo ACS: error_ (aviso, con el texto del error),
_bomba de calor bloqueada_ (aviso, estado `lockout`), _Termo ACS sin conexión_ (info) y _Termo ACS: agua sin calentar_
(info, discreto: sale en el panel _Avisos_ sin pantalla completa). Este último salta cuando el agua **no ha llegado a
acercarse al objetivo**: la temperatura actual **y** la máxima de las últimas 12 h (del historial del `water_heater`)
están más de 8 °C por debajo de la temperatura objetivo. No salta por el enfriamiento normal tras una ducha (el máximo
del día sí llegó), ni mientras la bomba lleva menos de 5 h calentando, ni con el termo apagado o en modo vacaciones.
En `?mock`, añade `&whcold` a la URL para ver el termo frío y su aviso.

El encendido/apagado del termo **no está** en el panel a propósito: se deja siempre encendido y, si hiciera falta, se
apaga desde Home Assistant.

## Panel lateral de eventos

Panel pequeño en el lateral izquierdo (sobre el plano) donde aparecen tarjetas **solas**, cada una con el vídeo de la
cámara afectada (fluido en escritorio; en las Shelly y el móvil, imagen cada 2 s). Hay dos motivos:

- **Puerta del garaje abierta**: si se abre cualquiera de las dos puertas sale la cámara del garaje, con cuánto tiempo
  lleva abierta.
- **Persona con la alarma puesta**: si la alarma está conectada (cualquier modo «armada», o saltando) y una cámara
  exterior detecta a una persona, sale esa cámara con el borde en rojo. Pueden salir varias a la vez (máximo 3, las más
  recientes). Sin alarma no sale nada.

Al terminar el motivo (puertas cerradas, ya no se detecta a la persona) **el vídeo sigue 10 segundos más** y entonces
la tarjeta se quita sola. Con la **X** se cierra solo en ese dispositivo (no se guarda: si recargas la página con el
motivo aún activo, vuelve a salir) y no reaparece hasta que el evento termine del todo y se repita.

Los eventos se definen en `src/lib/side-events.ts` (`SideEventWatcher`, `HOLD_MS` es la espera) y se pintan con
`src/widgets/side-panel.ts`.

## Cámaras

- **Instantáneas**: en el detalle de las cámaras (vista Exterior y capa Seguridad) cada cámara muestra su imagen, que se
  renueva cada 20 s; en el panel de Seguridad de la vista general, cada 30 s. El borde se pone en rojo con una persona y
  en ámbar con un gato (el movimiento genérico no resalta). Solo se actualizan con el panel visible. Las miniaturas de la vista Casa no llevan el nombre superpuesto
  (por el tamaño de la tablet).
- **Visor a pantalla completa**: tocar una imagen abre esa cámara en grande. Abajo hay un selector para cambiar de
  cámara y arriba el botón **Todas**, que muestra una cuadrícula con todas las cámaras; la cuadrícula se reparte sola para ocupar toda la pantalla (sin scroll, con el número de columnas que dé las
  imágenes más grandes); tocar una de ellas la abre en
  grande. **Ver todas** en el panel de Seguridad abre directamente la cuadrícula.
  - **Escritorio** (≥ 900 px con ratón): todas las cámaras **en directo y fluidas** (WebRTC a través de Home Assistant, sin
    librerías ni transcodificación), también en la cuadrícula.
  - **Shelly y móvil**: una **imagen que se renueva cada 3 s**, para no cargar la pantalla con vídeo.
- Si en escritorio el directo no arranca (12 s) se cae, en la cámara grande, a vídeo MJPEG de HA y, si tampoco, a
  imágenes cada segundo, con un botón **Reintentar directo**. El portero automático (sin vídeo en directo) solo muestra
  imágenes.
- **Portero (Fermax DuoX)**: su entidad `camera` solo guarda la foto de la última llamada y no tiene stream, así que
  se trata aparte (`src/lib/duox.ts`, usa los comandos WebSocket `duox/*` de la integración HACS `duox`):
  - **Miniatura**: al aparecer enseña la última foto guardada y, a la vez, enciende el monitor, recoge un fotograma
    de ahora mismo y la sustituye (se reutiliza 60 s para no encender el monitor a cada momento; no se renueva sola).
    Si falla, se queda con la de la última llamada.
  - **Cámara grande**: abre el vídeo en directo del portero (también en las Shelly). **Hablar y escuchar** descuelga:
    activa el micrófono y el audio de la puerta (Fermax solo lo envía al descolgar; el micrófono necesita HTTPS) y
    después permite silenciar el micrófono. Al cerrar se cuelga la llamada.
  - En la cuadrícula «Todas» el portero sale como miniatura, no en directo.
- Las cámaras salen de `ROOMS_DEF` (`camera` en cada cámara) y de `EXTRA_CAMERAS` en `src/house/rooms.ts`.

## Colocar los iconos a mano (modo Editar)

Solo en **pantallas de escritorio** (≥ 900 px de ancho, con ratón): abajo en el plano aparece el botón **Editar**. En
las Shelly y el móvil no existe; ahí solo se aplica lo que ya esté guardado en `dashboard.config.json`.

1. Pulsa **Editar**. Todos los iconos del plano se rotulan y se marcan con un borde discontinuo.
2. **Arrastra** cada icono a donde quieras (el plano se sigue moviendo arrastrando el fondo y con el zoom). Mientras
   editas, tocar un icono no enciende la luz ni abre nada. **Doble clic** sobre un icono lo devuelve a su sitio.
   Funciona en cualquier vista (casa, estancia o capa) y la posición vale para todas.
3. **Exportar JSON** abre un cuadro con el bloque `"marker_positions": {…}` (posiciones en metros del plano) y un
   botón **Copiar**. Pégalo dentro de [`dashboard.config.json`](dashboard.config.json), junto a `theme`, `weather`…
   (sin olvidar la coma), y despliega.
4. Hasta entonces tus cambios se guardan en el navegador de escritorio (un punto ámbar en **Editar** avisa de que hay
   cambios sin exportar). **Descartar cambios** vuelve a lo que hay en el archivo y **Por defecto** deja todos los
   iconos en su sitio original.

Se pueden mover las luces, persianas, dispositivos y sensores, las puertas del garaje y los accesos de las estancias.
Las posiciones personalizadas tienen prioridad sobre las del plano; la geometría (muros, muebles) no se edita.

## Alertas prioritarias

Ocupan toda la pantalla (fondo opaco) por encima de cualquier vista hasta que se descartan
([`src/lib/priority.ts`](src/lib/priority.ts), [`src/widgets/priority-alert.ts`](src/widgets/priority-alert.ts)):

- **Llaman a la puerta** (portero Fermax DuoX): salta cuando cambia `event.jardin_norte_portero_automatico_exterior_duox_doorbell`
  (o `binary_sensor.…_duox_doorbell_zero` se pone a `on`). Botones **Abrir puerta** (pide un segundo toque; llama a
  `lock.unlock` sobre `lock.jardin_norte_portero_automatico_exterior_duox_zero` y se cierra sola al abrir) y
  **Descartar**. Si nadie la toca, desaparece al abrir la puerta (también desde el móvil) o a los 30 segundos. Muestra la **foto de la llamada** (la que guarda Fermax, se consulta cada 3 s hasta que llega la de esta llamada) y no el vídeo, porque Fermax solo admite 8 dispositivos con vídeo a la vez y cada panel con el directo abierto le quitaría el hueco al móvil. Un botón **Ver en directo** abre el vídeo solo si alguien lo pide (sin audio ni micrófono; ver «Portero» en Cámaras).
- **Humo en la cocina** (`binary_sensor.sensor_humo_smoke`): mientras el detector detecte humo; va la primera si hay
  varias alertas. Botones **Silenciar la alarma** (interruptor `switch.sensor_humo_silence` del propio detector),
  **Ver en el plano** (lleva a la cocina) y **Descartar**. Descartada, no vuelve hasta que se despeje y detecte
  humo otra vez. Además, la automatización de Home Assistant «Alerta de humo en la cocina» avisa por Telegram en
  el grupo de **Alertas** (no en el de Notificaciones).
- **Fuga de agua en el limpiasuelos** (`binary_sensor.sensor_agua_dreame_water_leak`): mientras el sensor esté mojado.
  Botones **Ver en el plano** (lleva al salón), **Pausar el robot** (si está limpiando) y **Descartar**. Descartada,
  no vuelve hasta que el sensor se seque y se moje otra vez.
- **Fuga de agua en el lavadero** (`binary_sensor.sensor_agua_lavadero_water_leak`, junto al descalcificador y la
  lavadora): mientras el sensor esté mojado. Botones **Ver en el plano** (lleva al lavadero) y **Descartar**.
  Descartada, no vuelve hasta que el sensor se seque y se moje otra vez.
- **Fuga de agua bajo el fregadero** (`binary_sensor.sensor_agua_osmosis_water_leak`, junto al aparato de ósmosis):
  mientras el sensor esté mojado. Botones **Ver en el plano** (lleva a la cocina) y **Descartar**. Descartada, no
  vuelve hasta que el sensor se seque y se moje otra vez.

La alerta de fuga de Home Assistant (`input_boolean.alerta_fuga_agua`, la que hace parpadear en rojo los cortineros
WLED y avisa por Telegram) se activa al mojarse cualquiera de los tres sensores y **se desactiva sola 30 s después de
que todos estén secos**, y los LEDs vuelven a su estado anterior. Antes, o si se quiere cortarla ya, el aviso de
Telegram lleva el botón **Desactivar alerta**. Durante esos segundos con los sensores secos, el panel de **Avisos**
muestra «Alerta de fuga activa».

Las alertas descartadas se recuerdan en el navegador de cada pantalla. Para desactivarlas en una pantalla concreta:
`"priority_alerts": false` en la configuración de la tarjeta.

## Vista general, estancias y capas

Saludo y tiempo, avisos, alarma, acciones de toda
la casa, clima (aire acondicionado, temperatura y humedad de fuera con su gráfica histórica de las últimas 24 h (la previsión está en el saludo); las Shelly X2i no
miden temperatura ni humedad: la de cada estancia sale de sus sensores propios, ver más abajo), energía y batería; en cada estancia iluminación con escenas (Todo, Relax, Noche y Apagar; en **Baño 1 y Baño 2** son Todo, Relax (solo la hornacina), Rutinas (hornacina y espejo) y Apagar; en Cocina «Relax» es **Cocinar** y «Noche» solo enciende la barra al 5 %, ver `scenes` en `rooms.ts`), persianas y cortinas (estas se abren en horizontal, con su propio icono y tarjeta), ambiente, seguridad,
dispositivos; y las capas Luces, Persianas, Clima, Energía, Electrodomésticos, Seguridad y
Multimedia. Todas las vistas de estancia llevan la hora arriba a la derecha, junto al nombre. Las hojas de detalle (luz, instalación solar, depuradora) ocupan toda la pantalla con fondo opaco.

**Coste de la luz del mes.** La capa **Energía** lleva, bajo su cabecera, una tarjeta propia «Coste de la luz» del **mes natural** en curso (`widgets/energy-cost.ts`): un aviso **verde con check** si la previsión de fin de mes queda por debajo de la factura estimada (o en línea, con un margen del 3 %) y **rojo con alerta** si queda por encima, con lo que se prevé ahorrar o pagar de más; lo gastado hasta hoy, la previsión a fin de mes y la factura estimada (el ritmo de la última factura de Repsol, 8,3 kWh/día); una barra con lo gastado frente a lo que tocaría llevar hoy; y una gráfica del gasto acumulado del mes (real, previsión hasta fin de mes discontinua y factura estimada punteada). Se calcula con la energía comprada a la red (`grid_import_today`, histórico del mes + hoy en directo) y con la tarifa y la última factura **leídas solas de Repsol** por la integración HACS «Vivit Energy Portal» (`repsol_vivit`, cuenta del Área Cliente, se actualiza cada pocos días): importe de la última factura (`sensor.contrato_electricidad_villawachitos_ultima_factura`), precio de la energía y potencia y precio de potencia (término fijo). La integración no da las fechas de la factura: el periodo se deduce del ciclo de Repsol (del 26 al 25 de cada mes; la de diciembre de 2026 fue del 1 al 25, 24 días). La tarjeta indica al pie si la factura salió de Repsol o es el valor de respaldo. Si la integración falla (caída, cambio en el portal) se usan los valores de respaldo de `src/lib/tariff.ts` (factura de diciembre de 2026, 54,28 €), sin avisos de error; los impuestos y cargos regulados (IVA, impuesto eléctrico, SNOEE, bono social, contador) están fijos en ese archivo. La previsión sigue el ritmo del mes apoyado en 3 días de consumo de referencia, para no dar cifras disparatadas a principios de mes.

**Gráficas.** Eje vertical con valores redondos a la izquierda (y a la derecha para las series con escala propia, p. ej. la batería en %): una marca cada ~14 px de alto (de 4 a 11 según la gráfica), en pasos de 1, 2, 2,5 o 5 × 10ⁿ, con la marca de abajo en una cifra redonda igual o menor que el mínimo y la de arriba igual o mayor que el máximo (las potencias parten de 0 y los % no pasan de 100). Los dos ejes tienen siempre el mismo número de marcas, así que cada línea de la rejilla coincide con un valor de cada eje. Cada serie marca su **máximo (▲) y mínimo (▼)** con un punto y su valor en su color; los rótulos se colocan para no pisarse (si dos mínimos caen juntos, uno va debajo, al lado o, si no hay sitio, algo más lejos unido a su punto con una línea fina). Con una sola serie, además, el valor actual junto al último punto. Marcas de hora cada 1, 2, 3, 4, 6 o 12 h según el ancho. Al pasar el ratón o tocar una gráfica sale un globo con la hora y el valor de cada serie; en las barras (30 días, depuradora, bomba de calor), con la fecha y los valores. En «Últimas 24 horas» de la instalación solar: Solar (ámbar), Consumo (azul), De la red (lila, discontinua: lo que se compra a la red) y Batería (verde, eje derecho).

Estancias y dispositivos: [`src/house/rooms.ts`](src/house/rooms.ts); capas: [`src/house/layers.ts`](src/house/layers.ts)
(un dispositivo nuevo se añade ahí).

**Ambiente en primer lugar**: en **Oficina 1, Oficina 2, Baño 1, Baño 2, Dormitorio 1, 2 y 3 y Salón** la tarjeta de temperatura y humedad (sensores
`sensor.sensor_t_h_oficina_1_*`, `sensor.sensor_t_h_oficina_2_*`, `sensor.sensor_t_h_m_i_bano_1_*`, `sensor.sensor_t_h_m_i_bano_2_*`, `sensor.sensor_t_h_dormitorio_1_*` a `_3_*` y `sensor.sensor_t_h_salon_*`) sale la primera
de la estancia y con cifras grandes, para leerla de lejos en la Shelly de cada una (`climateFirst` en `rooms.ts`). El
Baño 1 y el Baño 2 además muestran su movimiento y su luz ambiente (tarjeta _Movimiento y luz_).

**Previsión**: bajo el saludo, dos gráficas de barras de la entidad `weather` configurada (usa las coordenadas de la casa):

- **Hoy, hora a hora (0–23 h)**: cada barra llega hasta la temperatura de esa hora y está apilada en dos tramos (azul hasta la mínima del día, cálido de la mínima a la temperatura). Se rotulan en grande la máxima y la mínima del día y la temperatura actual (barra con contorno); las horas pasadas salen apagadas. Si la previsión solo trae un dato cada 3 h (o faltan las horas ya pasadas), las horas intermedias se **estiman**: interpolación suave entre datos y, en los extremos del día, una curva diurna ajustada a la mínima y máxima. Tocar una barra muestra hora, temperatura, tiempo, lluvia y si es estimada. La gráfica tiene eje vertical con valores y líneas horizontales discretas; bajo ella, un icono cada 3 h con la probabilidad de lluvia.
- **Siguientes 5 días**: una columna delimitada por día (nombre y número, icono, probabilidad de lluvia) con la barra apilada mínima + (máxima − mínima) y ambos valores rotulados.

Los **iconos del tiempo son animados** (sol que gira, luna con estrellas, nubes que se desplazan, lluvia y nieve que caen, relámpagos, niebla y viento); solo animan `transform`/`opacity` y se paran con «reducir movimiento». Se usan también en el saludo y en el exterior. Se lee con `weather/subscribe_forecast`, así que la entidad debe soportar previsión diaria y por horas.

**Todos los avisos**: el botón _Ver todos los avisos_ del panel _Avisos_ abre una hoja con el catálogo completo de
avisos posibles, se cumplan o no. Arriba, _Activos ahora_ (en el color de su gravedad; tocar uno lleva a su
estancia); debajo, agrupados (Seguridad, Agua, Puertas, Cocina, Electrodomésticos, Piscina, Agua caliente, Meteorología, Energía, Sistema y
A pantalla completa), los que podrían saltar, cada uno con su condición y su gravedad. Tocar una fila despliega las
entidades de Home Assistant que vigila. Se abre aunque no haya ningún aviso.

**Problemas en las tarjetas de los dispositivos**: cuando un dispositivo tiene un problema, su tarjeta de la estancia
muestra un banner con el motivo real (el mismo texto que el aviso al que lleva): robot aspirador (error de la base o
del robot, p. ej. «Limpia la almohadilla de la mopa»; el marcador del plano pasa a «¡error!»), climatizador y
frigorífico (avería, y frigorífico demasiado caliente), lavavajillas (falta sal o abrillantador, requiere atención), lavadora
terminada, robot de piscina (errores y «ha terminado de limpiar»), arenero (cubo lleno o necesita limpieza), termo ACS (errores, bomba bloqueada, sin conexión) y batería solar
baja. Los errores del robot se traducen si están en `DREAME_ES` (`src/lib/problems.ts`); los demás salen tal cual.

**Menú de comidas**: la tarjeta _Menú_ de la vista general muestra la comida y la cena de hoy y de mañana. Las recetas
y su planificación se hacen en **Mealie** (add-on de Home Assistant); aquí solo se leen. Tocar una comida abre su receta
(tiempos, raciones, ingredientes, pasos, notas, enlace a la receta original y vídeo); _Ver todo el menú_ abre un
calendario por semanas (flechas y _Hoy_) con todas las comidas planificadas, también desayunos, meriendas, postres, etc.
Las comidas sin receta (solo nota, p. ej. «Comemos fuera») se ven pero no se abren. El vídeo sale del extra `video` de
la receta en Mealie o, si no está, del primer enlace de YouTube/Vimeo que haya en su descripción, notas o pasos.
Se lee con los servicios `mealie.get_mealplan` y `mealie.get_recipe` de la integración oficial; hace falta indicar su
`entry_id` en `mealie` (Ajustes → Dispositivos y servicios → Mealie, o en la URL de la integración). Sin `mealie` la
tarjeta no sale.

**Imágenes de las recetas**: miniatura junto a cada comida (tarjeta y calendario) y foto grande en la receta. Se cargan
directamente de Mealie, que por eso tiene publicado el puerto **9000** (add-on → Red). Por defecto se usa el mismo host
con el que se abrió el panel en ese puerto (`http://<host de HA>:9000`), lo que vale con Home Assistant por **http**
en la red local; con https o desde fuera el navegador bloquea imágenes http, así que sin `mealie_url` no se ven (no
molesta: simplemente no salen). Se puede fijar la dirección con `mealie_url`. Las imágenes de Mealie se sirven sin
sesión y la versión de la foto va en la URL, así que al cambiarla en Mealie se actualiza sola.

**Avisos meteorológicos (AEMET)**: aparecen en _Avisos_ (amarillo = info, naranja = aviso, rojo = importante) cuando
un sensor de alertas está activo. Home Assistant no trae las alertas de la AEMET por sí solo: hace falta la
integración **Meteoalarm** (publica los avisos de la AEMET para España). Se detectan solos los `binary_sensor` con
«meteoalarm» o «aemet» en el id, o se indican con `weather_alerts`.

**Alarma**: la capa **Seguridad** tiene, arriba, la misma tarjeta de alarma que la vista Casa, con todos sus
controles: estado y cuenta atrás, **Noche** / **Ausente**, **Desconectar** (con teclado si Alarmo pide PIN), sensores
detectados o sin vigilar, horario de la noche automática y modo **Silenciosa** / **Con sirena**. Tocar el marcador de la alarma en el plano lleva a esa tarjeta.

**Tocar para ver más**: las filas de Seguridad (puertas, sensores de agua), cada puerta de la calle y cada
cámara, el clima de la estancia y el tiempo abren el detalle de Home Assistant.

**Robot aspirador** (Dreame X60 Pro Master, `vacuum.x60_pro_master`): además de _Limpiar_ y _A la base_, el botón **Personalizar limpieza e historial** (o tocar su
marcador en el plano) abre una hoja con:

- **Modo**: solo aspirar, solo fregar, aspirar y fregar a la vez o **aspirar y luego fregar** (primero pasa la
  aspiradora y después la mopa, una tras otra); **potencia de aspirado** (silencio, estándar, fuerte, turbo), **humedad de la mopa**
  (poco húmeda, húmeda, muy mojada), **ruta de la mopa** (rápida, estándar, intensiva con contorno y zigzag, profunda)
  y **pasadas por estancia** (1–3). Sin mopa instalada solo deja aspirar.
- **Estancias**: botones _Interior_, _Exterior_ (el porche, lo único exterior del mapa del robot) y _Todo_, o _Elegir_
  y tocar las estancias en un plano sencillo: el número indica el orden de limpieza. Son las mismas que las del
  panel (Salón, Cocina y Entrada por separado). El **Dormitorio 3** sale como «sin mapa» y no se puede elegir hasta
  que el robot lo mapee.
- **Últimas limpiezas**: fecha, duración, superficie, tipo, si se interrumpió y por qué, si llevaba mopa, método,
  estancias donde no pudo entrar, y el desgaste de cepillos, filtro, sensores y ruedas (de
  `sensor.x60_pro_master_cleaning_history`).
- **Mapas**: el mapa en directo mientras limpia (o el último estado) y el recorrido de cada limpieza del historial, con
  una miniatura en cada tarjeta; tocar una la muestra en grande. Salen de `camera.x60_pro_master_map` (la integración
  de Dreame guarda las últimas 30 tareas con su imagen).
- Al empezar se desactiva CleanGenius y la limpieza personalizada del robot (si no, ignora estos ajustes), se fijan
  modo, succión y humedad, se ordena la secuencia de estancias y se llama a `dreame_vacuum.vacuum_clean_segment`.

**Modo kiosko**: el despliegue oculta la cabecera y la barra lateral de Home Assistant (`"kiosk": true` en
`deploy.json`). El botón **Ajustes** del final de la barra inferior las muestra (recarga con `?disable_km`, que es como
lo desactiva kiosk-mode) para entrar en ajustes u otros paneles; el mismo botón, ahora **Kiosko**, vuelve a ocultarlas.
Volver a abrir el panel desde la barra lateral también lo deja en kiosko. Se quita con `"kiosk_toggle": false`.

Tras `idle_return_seconds` (180 s por defecto) sin tocar la pantalla vuelve a la vista por defecto de su dashboard
(ver [Dashboards, vista por defecto y sensor de luz](#dashboards-vista-por-defecto-y-sensor-de-luz)) y deshace el zoom del plano.

En pantallas estrechas (paneles verticales), si la vista por defecto es una estancia, al arrancar y al volver por
inactividad el contenido sale ya desplazado: los controles de la estancia parten del borde superior y el plano queda
encima, a un gesto de scroll hacia arriba. En «Casa General» y en pantallas anchas no cambia nada.

## Configuración de la tarjeta

```json
{
  "type": "custom:functional-v2",
  "title": "Villawachitos",
  "theme": "auto",
  "weather": "weather.forecast_casa",
  "weather_alerts": ["binary_sensor.meteoalarm"],
  "alarm": "alarm_control_panel.alarma_vivienda",
  "mealie": "<entry_id de la integración Mealie>",
  "mealie_url": "http://homeassistant.local:9000",
  "idle_return_seconds": 180,
  "priority_alerts": true,
  "kiosk_toggle": true,
  "marker_positions": {
    "light.jardin_sur_luz_piscina": [-1.25, 11.3]
  }
}
```

## Refresco automático

- **Suave** (cada 5 min y al volver a ser visible la pestaña): vacía la caché de datos históricos, vuelve a pedir
  gráficas y previsión del tiempo, y comprueba que el websocket con HA responde (`ping`). Si no responde en 8 s
  (típico de un panel de pared con la conexión colgada, que deja los valores congelados), recarga la página.
- **Duro** (cada 3 h): recarga la página para coger la última versión desplegada, también en los paneles Shelly.
  Si hay alguien tocando la pantalla se espera a que pasen 30 s sin actividad.
- **Nunca se recarga con HA caído**: al reiniciar Home Assistant, una recarga a destiempo dejaba el navegador de los
  paneles Shelly en su pantalla de error («Reintentar», «Volver a cargar URL»…), de la que no salía solo. Ahora, antes
  de cualquier recarga (suave o dura), el dashboard sondea cada 5 s esta misma página y la API de HA y solo recarga
  cuando responden bien dos veces seguidas (3 s entre ambas). Mientras HA está caído la página se queda como está y se
  reconecta sola.

Código en [`src/lib/refresh.ts`](src/lib/refresh.ts).

## Desarrollo y despliegue

| Tarea de VSCode                            | Qué hace                                                                                     |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| **Functional v2: servidor de desarrollo**  | `http://localhost:5176/dev/index.html` (datos reales; `?mock` simulados; `?dark` / `?light`) |
| **Functional v2: deploy a Home Assistant** | Build → SSH → recurso `?v=<hash>` → todos los dashboards de `deploy.json`                    |
| Functional v2: typecheck y lint            | Comprobaciones                                                                               |

Con `?mock`, la barra de desarrollo tiene los botones **Timbre**, **Fuga robot**, **Fuga lavadero** y **Fuga ósmosis** para probar las alertas (y **Luz**
para el tema según el sensor de luz); las
persianas simuladas tardan unos segundos en moverse (para ver su animación) y el portero se vuelve a cerrar solo.

Usa el `.env` compartido de `villawachitos/dashboards/.env` y el script común de
[`../shared/scripts/deploy.mjs`](../shared/scripts/deploy.mjs), configurado en [`deploy.json`](deploy.json).
