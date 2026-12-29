import { LitElement, css, html, nothing } from "lit";
import { customElement, property, state } from "lit/decorators.js";
import {
  mdiAlertOutline,
  mdiShieldHomeOutline,
  mdiShieldLockOutline,
  mdiShieldOffOutline,
  mdiWeatherNight,
} from "@mdi/js";
import type { HassEntity, HomeAssistant } from "../types";
import { shared } from "../styles/tokens";
import { ALARM_ES, call, icon, isOn, relTime, st } from "../lib/ha";
import "./alarm-keypad";

/** Modo silencioso de la alarma: sin sirenas ni avisos sonoros, solo Telegram. */
const SILENT_MODE = "input_boolean.alarma_modo_silencioso";
/** Horario de la conexión automática en modo Noche (automatización «Alarma: horario de noche»). */
const NIGHT_ON = "input_datetime.alarma_noche_conectar";
const NIGHT_OFF = "input_datetime.alarma_noche_desconectar";
const hhmm = (v?: string) => (v && /^\d{2}:\d{2}/.test(v) ? v.slice(0, 5) : "—");

/**
 * Tarjeta de la alarma (Alarmo) con todos sus controles: estado, conectar Noche / Ausente,
 * desconectar (con teclado si Alarmo pide PIN), cuenta atrás, sensores abiertos, horario de la
 * noche automática y modo silencioso. La usan la vista Casa y la capa Seguridad.
 * El contenido hijo (puertas, cámaras…) se muestra entre las notas y el pie.
 */
@customElement("fv2-alarm-card")
export class AlarmCard extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @property() entity = "";
  @state() private armed?: string;
  @state() private now = new Date();
  @state() private keypad = false;
  private timers: number[] = [];

  connectedCallback(): void {
    super.connectedCallback();
    // Cuenta atrás (conectando / prealarma): refresco cada segundo solo mientras dura.
    this.timers = [
      window.setInterval(() => {
        const s = st(this.hass, this.entity)?.state;
        if (s === "arming" || s === "pending") this.now = new Date();
      }, 1_000),
      window.setInterval(() => (this.now = new Date()), 20_000),
    ];
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.timers.forEach((t) => window.clearInterval(t));
  }

  /** Acción que pide un segundo toque en 4 s. */
  private confirm(key: string, action: () => void): void {
    if (this.armed === key) {
      this.armed = undefined;
      action();
      return;
    }
    this.armed = key;
    window.setTimeout(() => this.armed === key && (this.armed = undefined), 4000);
  }

  /** Botones de la alarma: conectar (Noche / Ausente) sin código; desconectar con PIN si Alarmo lo pide. */
  private actions(a: HassEntity) {
    const id = this.entity;
    const state = a.state;
    const svc = (service: string) => call(this.hass, "alarm_control_panel", service, { entity_id: id });
    if (state === "disarmed")
      return html`<div class="alarm-btns">
        <button
          class="btn ${this.armed === "night" ? "armed" : "primary"}"
          @click=${() => this.confirm("night", () => svc("alarm_arm_night"))}
        >
          ${icon(mdiWeatherNight)} ${this.armed === "night" ? "¿Seguro?" : "Noche"}
        </button>
        <button
          class="btn ${this.armed === "away" ? "armed" : "primary"}"
          @click=${() => this.confirm("away", () => svc("alarm_arm_away"))}
        >
          ${icon(mdiShieldHomeOutline)} ${this.armed === "away" ? "¿Seguro?" : "Ausente"}
        </button>
      </div>`;
    if (state === "unavailable" || state === "unknown") return nothing;
    // Con código configurado en Alarmo (`code_format`), se abre el teclado; sin código, se confirma con un toque.
    const needsCode = !!a.attributes.code_format;
    return html`<button
      class="btn ${this.armed === "alarm" ? "armed" : "danger"}"
      @click=${() => (needsCode ? (this.keypad = true) : this.confirm("alarm", () => svc("alarm_disarm")))}
    >
      ${icon(mdiShieldOffOutline)}
      ${this.armed === "alarm" ? "¿Seguro?" : state === "arming" ? "Cancelar" : "Desconectar"}
    </button>`;
  }

  /** Segundos que quedan de la cuenta atrás de Alarmo (salida o entrada), o undefined. */
  private countdown(a: HassEntity): number | undefined {
    const delay = Number(a.attributes.delay);
    if (!delay || (a.state !== "arming" && a.state !== "pending")) return undefined;
    const left = delay - (this.now.getTime() - new Date(a.last_changed).getTime()) / 1000;
    return Math.max(0, Math.round(left));
  }

  render() {
    const id = this.entity;
    const a = st(this.hass, id);
    const state = a?.state ?? "unavailable";
    const armed = state.startsWith("armed");
    const triggered = state === "triggered";
    const pending = state === "pending";
    const left = a ? this.countdown(a) : undefined;
    const silent = isOn(this.hass, SILENT_MODE);
    const names = (v: unknown): string[] =>
      (Array.isArray(v) ? v : v && typeof v === "object" ? Object.keys(v) : []).map((e) =>
        String(st(this.hass, String(e))?.attributes.friendly_name ?? e),
      );
    const openNames = names(a?.attributes.open_sensors);
    const bypassed = names(a?.attributes.bypassed_sensors);
    return html`
      <section class="glass card sec ${triggered || pending ? "alarm" : armed ? "armed" : ""}">
        <header class="card-head">
          <span class="ico"
            >${icon(triggered || pending ? mdiAlertOutline : armed ? mdiShieldLockOutline : mdiShieldOffOutline)}</span
          >
          <div class="grow ttl">
            <b>Alarma</b>
            <span
              >${ALARM_ES[state] ?? state}${left !== undefined ? ` · ${left} s` : a ? ` · ${relTime(a.last_changed)}` : ""}</span
            >
          </div>
          ${a && id ? this.actions(a) : nothing}
        </header>
        ${
          pending
            ? html`<p class="alarm-note">
                Prealarma: desconecta antes de ${left ?? 0} s si es una falsa alarma.
              </p>`
            : nothing
        }
        ${
          (pending || triggered) && openNames.length
            ? html`<p class="alarm-note">Detectado: ${openNames.join(", ")}</p>`
            : nothing
        }
        ${armed && bypassed.length ? html`<p class="alarm-note muted">Sin vigilar: ${bypassed.join(", ")}</p>` : nothing}
        ${
          this.keypad && id
            ? html`<fv2-alarm-keypad
                .hass=${this.hass}
                .entity=${id}
                @close=${() => (this.keypad = false)}
              ></fv2-alarm-keypad>`
            : nothing
        }
        <slot></slot>
        <div class="sec-foot">
          <span class="faint"
            >${icon(mdiWeatherNight)} Noche automática ${hhmm(st(this.hass, NIGHT_ON)?.state)} →
            ${hhmm(st(this.hass, NIGHT_OFF)?.state)}</span
          >
          <button
            class="chip ${silent ? "on" : ""}"
            title="Sin sirenas ni avisos sonoros; solo Telegram"
            @click=${() => call(this.hass, "input_boolean", "toggle", { entity_id: SILENT_MODE })}
          >
            ${silent ? "Silenciosa" : "Con sirena"}
          </button>
        </div>
      </section>
    `;
  }

  static styles = [
    shared,
    css`
      :host {
        display: block;
      }
      .ttl {
        display: grid;
      }
      .ttl b {
        color: var(--text);
      }
      .ttl span {
        font-weight: 500;
        font-size: var(--fs-label);
      }
      .sec.armed {
        background: var(--terracotta-soft);
      }
      .sec.alarm {
        background: var(--danger-soft);
        border-color: var(--danger);
      }
      .sec.alarm .ico {
        animation: shake 1.2s ease-in-out infinite;
      }
      .sec .card-head {
        flex-wrap: wrap;
        row-gap: 10px;
      }
      .alarm-btns {
        display: flex;
        gap: 6px;
        margin-left: auto;
      }
      .alarm-note {
        margin: 0;
        font-size: var(--fs-small);
        font-weight: 600;
      }
      .alarm-note.muted {
        font-weight: 400;
      }
      .sec-foot {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 8px;
        font-size: var(--fs-label);
      }
      .sec-foot .faint {
        display: flex;
        align-items: center;
        gap: 4px;
      }
      .sec-foot svg {
        width: 14px;
        height: 14px;
      }
      .sec-foot .chip {
        padding: 4px 10px;
        border-radius: 999px;
        background: var(--chip);
        color: var(--text);
        font-size: var(--fs-label);
        font-weight: 600;
      }
      .sec-foot .chip.on {
        background: var(--sky-soft);
        color: var(--sky);
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "fv2-alarm-card": AlarmCard;
  }
}
