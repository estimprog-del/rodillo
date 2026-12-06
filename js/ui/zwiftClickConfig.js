// js/ui/zwiftClickConfig.js - Configuración del mapeo de los mandos Zwift Click
import { showModal, hideModal } from "../modules/ui.js";
import { showToast } from "../modules/toast.js";
import { t } from "../core/i18n.js";
import {
  ZWIFT_CLICK_ACTIONS,
  ZWIFT_CLICK_BUTTONS_BY_SIDE,
  ZWIFT_CLICK_BUTTON_LABELS,
  getZwiftClickMapping,
  saveZwiftClickMapping,
  restoreZwiftClickMapping,
  setZwiftClickCaptureMode,
  onZwiftClickPress,
} from "../modules/zwiftClick.js";

const SIDES = ["LEFT", "RIGHT"];
const SIDE_NAMES = { LEFT: "izquierdo", RIGHT: "derecho" };
let initialized = false;
let returnToSettings = false;

function getGroupedActions() {
  const groups = new Map();
  for (const action of ZWIFT_CLICK_ACTIONS) {
    if (!groups.has(action.group)) groups.set(action.group, []);
    groups.get(action.group).push(action);
  }
  return groups;
}

function renderOptions(currentAction) {
  const groups = getGroupedActions();
  return [...groups.entries()]
    .map(([group, actions]) => {
      const options = actions
        .map(
          (action) =>
            `<option value="${action.id}"${
              action.id === currentAction ? " selected" : ""
            }>${action.label}</option>`,
        )
        .join("");
      return `<optgroup label="${group}">${options}</optgroup>`;
    })
    .join("");
}

function renderButtonRow(side, button, press) {
  const mapping = getZwiftClickMapping();
  const current = (mapping[side] && mapping[side][button]) || { short: "none", long: "none" };
  const value = press === "short" ? current.short : current.long;
  const isLongActive = press === "long" && value !== "none";
  const isShortActive = press === "short" && value !== "none" && value !== "none";
  const rowClasses = isLongActive ? "long-active" : "";
  return `
    <div class="zwift-click-row ${rowClasses}" data-side="${side}" data-button="${button}" data-press="${press}">
      <span class="zwift-click-key">${ZWIFT_CLICK_BUTTON_LABELS[button]}</span>
      <select
        data-side="${side}"
        data-button="${button}"
        data-press="${press}"
        aria-label="Pulsación ${press === "short" ? "corta" : "larga (mantener)"} del botón ${ZWIFT_CLICK_BUTTON_LABELS[button]} (${SIDE_NAMES[side]})"
      >${renderOptions(value)}</select>
    </div>
  `;
}

function renderMapping() {
  const mapping = getZwiftClickMapping();
  for (const side of SIDES) {
    for (const press of ["short", "long"]) {
      const container = document.getElementById(`zwift-click-rows-${side}-${press}`);
      if (!container) continue;
      container.innerHTML = ZWIFT_CLICK_BUTTONS_BY_SIDE[side]
        .map((button) => renderButtonRow(side, button, press))
        .join("");
    }
  }
}

function setActiveTab(side) {
  document.querySelectorAll(".zwift-click-tab").forEach((tab) => {
    const active = tab.dataset.side === side;
    tab.classList.toggle("is-active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll(".zwift-click-panel").forEach((panel) => {
    panel.classList.toggle("is-active", panel.dataset.side === side);
  });
}

function openConfig() {
  const settingsModal = document.getElementById("modal-settings");
  returnToSettings = Boolean(
    settingsModal && settingsModal.classList.contains("active"),
  );
  if (returnToSettings) hideModal("settings");
  renderMapping();
  setActiveTab("LEFT");
  // Mientras se configura no se ejecutan acciones: solo se marca el botón.
  setZwiftClickCaptureMode(true);
  showModal("zwift-click");
}

function closeConfig() {
  setZwiftClickCaptureMode(false);
  hideModal("zwift-click");
  if (returnToSettings) {
    returnToSettings = false;
    showModal("settings");
  }
}

export function initZwiftClickConfig() {
  if (initialized) return;
  initialized = true;

  const openButton = document.getElementById("btn-open-zwift-click-config");
  openButton?.addEventListener("click", openConfig);

  const closeButton = document.getElementById("btn-close-zwift-click");
  closeButton?.addEventListener("click", closeConfig);

  document.querySelectorAll(".zwift-click-tab").forEach((tab) => {
    tab.addEventListener("click", () => setActiveTab(tab.dataset.side));
  });

  const modal = document.getElementById("modal-zwift-click");

  // Si el modal se cierra por otra vía (p. ej. se reabre Ajustes encima),
  // hay que devolver el control a los botones para no dejar el modo captura.
  if (modal && typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(() => {
      if (!modal.classList.contains("active")) {
        setZwiftClickCaptureMode(false);
      }
    });
    observer.observe(modal, { attributes: true, attributeFilter: ["class"] });
  }

  modal?.addEventListener("change", (event) => {
    const select = event.target.closest("select[data-side][data-button][data-press]");
    if (!select) return;
    const { side, button, press } = select.dataset;
    const mapping = getZwiftClickMapping();
    if (!mapping[side]) mapping[side] = {};
    if (!mapping[side][button]) mapping[side][button] = { short: "none", long: "none" };
    if (press === "short") mapping[side][button].short = select.value;
    else if (press === "long") mapping[side][button].long = select.value;
    saveZwiftClickMapping(mapping);
    renderMapping();
    showToast(t("toast.mapeoSaved"), "info", 800);
  });

  for (const side of SIDES) {
    document
      .getElementById(`btn-zwift-restore-${side}`)
      ?.addEventListener("click", () => {
        restoreZwiftClickMapping(side);
        renderMapping();
        showToast(`Mando ${SIDE_NAMES[side]} restaurado`, "info", 1200);
      });
  }

  document
    .getElementById("btn-zwift-restore-all")
    ?.addEventListener("click", () => {
      restoreZwiftClickMapping();
      renderMapping();
      showToast(t("toast.mandoRestored"), "info", 1200);
    });

  // Al pulsar un botón real se resalta su fila para identificarlo.
  onZwiftClickPress(({ side, button }) => {
    if (!modal || !modal.classList.contains("active")) return;
    if (window.matchMedia("(max-width: 767px)").matches) {
      setActiveTab(side);
    }
    const rows = modal.querySelectorAll(
      `.zwift-click-row[data-side="${side}"][data-button="${button}"]`,
    );
    if (!rows.length) return;
    for (const row of rows) {
      row.classList.add("is-detected");
      window.clearTimeout(row._detectedTimer);
      row._detectedTimer = window.setTimeout(() => {
        row.classList.remove("is-detected");
      }, 2500);
    }
  });
}
