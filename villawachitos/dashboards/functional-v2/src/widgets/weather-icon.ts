/**
 * Iconos meteorológicos animados en SVG propio (sol que gira, nubes que derivan, lluvia y nieve que caen,
 * relámpagos, niebla y viento). Respetan las reglas del panel: colores opacos y solo se animan
 * `transform` y `opacity`. Los `@keyframes` van en `weatherIconCss`, que se incluye en `shared`.
 */
import { css, html, svg, type SVGTemplateResult, type TemplateResult } from "lit";

/** Condiciones de HA agrupadas por el dibujo que usan. */
type Kind =
  | "sunny"
  | "night"
  | "partly"
  | "partly-night"
  | "cloudy"
  | "rainy"
  | "pouring"
  | "storm"
  | "snowy"
  | "sleet"
  | "hail"
  | "fog"
  | "windy";

function kindOf(condition: string | undefined, night: boolean): Kind {
  switch (condition) {
    case "sunny":
      return night ? "night" : "sunny";
    case "clear-night":
      return "night";
    case "partlycloudy":
      return night ? "partly-night" : "partly";
    case "cloudy":
    case "exceptional":
      return "cloudy";
    case "rainy":
      return "rainy";
    case "pouring":
      return "pouring";
    case "lightning":
    case "lightning-rainy":
      return "storm";
    case "snowy":
      return "snowy";
    case "snowy-rainy":
      return "sleet";
    case "hail":
      return "hail";
    case "fog":
      return "fog";
    case "windy":
    case "windy-variant":
      return "windy";
    default:
      return night ? "night" : "partly";
  }
}

const CLOUD_PATH = "M18 46a10 10 0 0 1 1.6-19.9A14 14 0 0 1 46.5 24 11 11 0 0 1 46 46Z";

/** Ocho rayos como un solo trazo (sin transformaciones, para poder girarlos enteros). */
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315]
  .map((a) => {
    const r = (a * Math.PI) / 180;
    const p = (d: number) => `${(Math.sin(r) * d).toFixed(2)} ${(-Math.cos(r) * d).toFixed(2)}`;
    return `M${p(14.5)}L${p(19)}`;
  })
  .join("");

const sun = (x: number, y: number, s = 1) => svg`
  <g transform="translate(${x} ${y}) scale(${s})">
    <g class="wx-spin">
      <path d=${RAYS} stroke="var(--wx-sun)" stroke-width="3.6" stroke-linecap="round" fill="none"></path>
    </g>
    <circle class="wx-pulse" r="10" fill="var(--wx-sun)"></circle>
  </g>`;

const moon = (x: number, y: number, s = 1) => svg`
  <g transform="translate(${x} ${y}) scale(${s})">
    <path class="wx-pulse" d="M4 -18a18 18 0 1 0 14 24A14 14 0 0 1 4 -18Z" fill="var(--wx-moon)"></path>
  </g>`;

const stars = svg`
  <circle class="wx-twinkle" cx="46" cy="14" r="2" fill="var(--wx-moon)"></circle>
  <circle class="wx-twinkle d2" cx="54" cy="28" r="1.6" fill="var(--wx-moon)"></circle>
  <circle class="wx-twinkle d3" cx="38" cy="8" r="1.4" fill="var(--wx-moon)"></circle>`;

const cloud = (cls = "wx-drift", fill = "var(--wx-cloud)", t = "") =>
  svg`<g transform="${t}"><path class="${cls}" d=${CLOUD_PATH} fill="${fill}"></path></g>`;

const drops = (n: number, cls: string) =>
  Array.from(
    { length: n },
    (_, i) =>
      svg`<rect class="${cls} wx-fall" style="animation-delay:${(i * -0.45).toFixed(2)}s" x="${
        (n === 3 ? 21 : 17) + i * (n === 3 ? 11 : 8.5)
      }" y="48" width="3" height="8" rx="1.5" fill="var(--wx-rain)"></rect>`,
  );

const flakes = Array.from(
  { length: 4 },
  (_, i) =>
    svg`<circle class="wx-snow" style="animation-delay:${(i * -0.7).toFixed(2)}s" cx="${
      20 + i * 9
    }" cy="50" r="2.4" fill="var(--wx-snow)"></circle>`,
);

const bolt = svg`<path class="wx-flash" d="M33 38 24 52h7l-3 10 11-15h-7l4-9Z" fill="var(--wx-sun)"></path>`;

function art(kind: Kind): SVGTemplateResult {
  switch (kind) {
    case "sunny":
      return sun(32, 32, 1.15);
    case "night":
      return svg`${moon(30, 34, 1.1)}${stars}`;
    case "partly":
      return svg`${sun(24, 22, 0.85)}${cloud("wx-drift", "var(--wx-cloud)", "translate(4 6)")}`;
    case "partly-night":
      return svg`${moon(24, 24, 0.85)}${stars}${cloud("wx-drift", "var(--wx-cloud)", "translate(4 6)")}`;
    case "cloudy":
      return svg`${cloud("wx-drift-r", "var(--wx-cloud-dark)", "translate(10 -6) scale(0.8)")}${cloud()}`;
    case "rainy":
      return svg`${cloud("wx-drift", "var(--wx-cloud-dark)", "translate(0 -4)")}${drops(3, "")}`;
    case "pouring":
      return svg`${cloud("wx-drift", "var(--wx-cloud-dark)", "translate(0 -4)")}${drops(5, "fast")}`;
    case "storm":
      return svg`${cloud("wx-drift", "var(--wx-cloud-dark)", "translate(0 -8)")}${bolt}`;
    case "snowy":
      return svg`${cloud("wx-drift", "var(--wx-cloud)", "translate(0 -4)")}${flakes}`;
    case "sleet":
      return svg`${cloud("wx-drift", "var(--wx-cloud-dark)", "translate(0 -4)")}${drops(2, "")}
        <circle class="wx-snow" cx="42" cy="50" r="2.4" fill="var(--wx-snow)"></circle>
        <circle class="wx-snow" style="animation-delay:-0.8s" cx="50" cy="50" r="2.4" fill="var(--wx-snow)"></circle>`;
    case "hail":
      return svg`${cloud("wx-drift", "var(--wx-cloud-dark)", "translate(0 -4)")}${flakes.map(
        (f, i) => (i % 2 ? f : svg`<circle class="wx-snow fast" style="animation-delay:${i * -0.3}s" cx="${20 + i * 9}" cy="50" r="2.8" fill="var(--wx-rain)"></circle>`),
      )}`;
    case "fog":
      return svg`${cloud("wx-drift", "var(--wx-cloud)", "translate(0 -8) scale(0.95)")}
        <rect class="wx-slide" x="12" y="46" width="40" height="3.6" rx="1.8" fill="var(--wx-fog)"></rect>
        <rect class="wx-slide-r" x="16" y="53" width="36" height="3.6" rx="1.8" fill="var(--wx-fog)"></rect>
        <rect class="wx-slide" style="animation-delay:-1.4s" x="10" y="60" width="28" height="3.6" rx="1.8" fill="var(--wx-fog)"></rect>`;
    case "windy":
      return svg`
        <g class="wx-slide"><path d="M8 24h34a7 7 0 1 0-7-7" fill="none" stroke="var(--wx-cloud)" stroke-width="4" stroke-linecap="round"></path></g>
        <g class="wx-slide-r"><path d="M8 36h44a7 7 0 1 1-7 7" fill="none" stroke="var(--wx-cloud-dark)" stroke-width="4" stroke-linecap="round"></path></g>
        <g class="wx-slide" style="animation-delay:-1.1s"><path d="M8 48h22" fill="none" stroke="var(--wx-cloud)" stroke-width="4" stroke-linecap="round"></path></g>`;
  }
}

/** Icono animado para una condición de HA. `night` cambia sol por luna (cielo despejado / poco nuboso). */
export function weatherIcon(condition: string | undefined, night = false): TemplateResult {
  return html`<svg class="wx" viewBox="0 0 64 64" aria-hidden="true">${art(kindOf(condition, night))}</svg>`;
}

/** ¿Es de noche a esa hora? (aproximación sin sol: 21:00–7:00; en pantalla de hoy se usa `sun.sun` si hay). */
export const isNightHour = (h: number) => h >= 21 || h < 7;

export const weatherIconCss = css`
  svg.wx {
    width: 1.8em;
    height: 1.8em;
    flex: none;
    overflow: visible;
  }
  /* Solo los elementos animados giran/escalan sobre su propio centro */
  svg.wx [class*="wx-"] {
    transform-box: fill-box;
    transform-origin: center;
  }
  .wx-spin {
    animation: wx-spin 24s linear infinite;
  }
  .wx-pulse {
    animation: wx-pulse 4s ease-in-out infinite;
  }
  .wx-drift {
    animation: wx-drift 6s ease-in-out infinite;
  }
  .wx-drift-r {
    animation: wx-drift 7s ease-in-out infinite reverse;
  }
  .wx-fall {
    animation: wx-fall 1.3s linear infinite;
  }
  .wx-fall.fast {
    animation-duration: 0.8s;
  }
  .wx-snow {
    animation: wx-snow 3s linear infinite;
  }
  .wx-snow.fast {
    animation: wx-fall 1s linear infinite;
  }
  .wx-flash {
    animation: wx-flash 2.6s steps(1, end) infinite;
  }
  .wx-twinkle {
    animation: wx-twinkle 3s ease-in-out infinite;
  }
  .wx-twinkle.d2 {
    animation-delay: -1s;
  }
  .wx-twinkle.d3 {
    animation-delay: -2s;
  }
  .wx-slide {
    animation: wx-slide 4s ease-in-out infinite;
  }
  .wx-slide-r {
    animation: wx-slide 5s ease-in-out infinite reverse;
  }
  @keyframes wx-spin {
    to {
      transform: rotate(360deg);
    }
  }
  @keyframes wx-pulse {
    50% {
      transform: scale(1.07);
    }
  }
  @keyframes wx-drift {
    50% {
      transform: translateX(4px);
    }
  }
  @keyframes wx-fall {
    0% {
      transform: translateY(-5px);
      opacity: 0;
    }
    25% {
      opacity: 1;
    }
    100% {
      transform: translateY(9px);
      opacity: 0;
    }
  }
  @keyframes wx-snow {
    0% {
      transform: translate(-2px, -5px);
      opacity: 0;
    }
    25% {
      opacity: 1;
    }
    50% {
      transform: translate(2px, 2px);
    }
    100% {
      transform: translate(-2px, 10px);
      opacity: 0;
    }
  }
  @keyframes wx-flash {
    0%,
    55%,
    65%,
    100% {
      opacity: 0;
    }
    58%,
    62%,
    70%,
    90% {
      opacity: 1;
    }
  }
  @keyframes wx-twinkle {
    50% {
      opacity: 0.25;
      transform: scale(0.6);
    }
  }
  @keyframes wx-slide {
    50% {
      transform: translateX(6px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    svg.wx * {
      animation: none !important;
    }
  }
`;
