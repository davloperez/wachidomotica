import { LitElement, css, html, nothing } from "lit";
import { customElement, property } from "lit/decorators.js";
import { mdiClose } from "@mdi/js";
import type { HomeAssistant } from "../types";
import { shared } from "../styles/tokens";
import { icon } from "../lib/ha";
import { camAlert } from "../lib/cameras";
import type { SideEvent } from "../lib/side-events";
import "./cam-live";

/**
 * Panel lateral izquierdo de eventos dinámicos: una tarjeta pequeña por evento activo, con su cámara.
 * Evento: `dismiss` (detail = clave del evento) al cerrar una tarjeta.
 */
@customElement("fv2-side-panel")
export class SidePanel extends LitElement {
  @property({ attribute: false }) hass?: HomeAssistant;
  @property({ attribute: false }) events: SideEvent[] = [];
  /** Vídeo fluido (escritorio) o imagen cada 2 s (paneles Shelly) */
  @property({ type: Boolean }) live = false;

  private close(key: string): void {
    this.dispatchEvent(new CustomEvent("dismiss", { detail: key, bubbles: true, composed: true }));
  }

  render() {
    if (!this.events.length) return nothing;
    return html`${this.events.map(
      (e) =>
        html`<section class="card ${e.tone ?? ""}" aria-label=${e.title}>
          <header>
            <div class="ttl">
              <b>${e.title}</b>
              <span>${e.subtitle}</span>
            </div>
            <button class="round" title="Cerrar" @click=${() => this.close(e.key)}>${icon(mdiClose)}</button>
          </header>
          <fv2-cam-live
            .hass=${this.hass}
            .entity=${e.camera}
            .live=${this.live}
            .snapEvery=${2}
            .alert=${camAlert(this.hass, e)}
          ></fv2-cam-live>
        </section>`,
    )}`;
  }

  static styles = [
    shared,
    css`
      :host {
        position: absolute;
        left: var(--space-2);
        top: 64px;
        z-index: 20;
        width: min(44%, 280px);
        display: grid;
        gap: var(--space-2);
        pointer-events: none;
      }
      .card {
        pointer-events: auto;
        display: grid;
        gap: 6px;
        padding: 8px;
        border-radius: var(--radius-sm);
        background: var(--glass);
        border: 2px solid var(--amber);
        animation: slide 250ms var(--ease) both;
      }
      .card.person {
        border-color: var(--danger);
      }
      header {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .ttl {
        flex: 1;
        min-width: 0;
        display: grid;
        line-height: 1.2;
      }
      .ttl b {
        font-size: var(--fs-label);
      }
      .ttl span {
        font-size: var(--fs-label);
        color: var(--text-muted);
      }
      .round {
        flex: none;
      }
      @keyframes slide {
        from {
          transform: translateX(-24px);
          opacity: 0;
        }
      }
    `,
  ];
}

declare global {
  interface HTMLElementTagNameMap {
    "fv2-side-panel": SidePanel;
  }
}
