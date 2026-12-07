import { state } from "./state.js";
import { setElDisplay } from "./ui.js";
import { showToast } from "./toast.js";
import { zwiftClickConnections } from "./zwiftClick.js";
import { t } from "../core/i18n.js";

export function createSensorConnectionsController() {
  const bleManager = () => window.BleManager;
  const IOS_WEB_BLE_BROWSER = /Bluefy|WebBLE/i;
  const metricSignalTimes = {
    power: null,
    heartRate: null,
    cadence: null,
    speed: null,
  };
  const metricIndicators = {
    power: { id: "indicator-PWR", label: "Potencia" },
    heartRate: { id: "indicator-HR", label: "Pulso" },
    cadence: { id: "indicator-CAD", label: "Cadencia" },
    speed: { id: "indicator-SPD", label: "Velocidad" },
  };
  let metricQualityInterval = null;
  let lastBleError = null;

  function isIosDevice() {
    return (
      /iPad|iPhone|iPod/.test(navigator.userAgent || "") ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    );
  }

  function describeBrowser() {
    const ua = navigator.userAgent || "";
    if (/Bluefy/i.test(ua)) return "Bluefy (iOS/iPadOS)";
    if (/WebBLE/i.test(ua)) return "WebBLE (iOS/iPadOS)";
    if (/Edg\//.test(ua)) return "Microsoft Edge";
    if (/OPR\//.test(ua)) return "Opera";
    if (/Firefox\//.test(ua)) return "Firefox";
    if (/Chrome\//.test(ua)) return "Google Chrome";
    if (/Safari\//.test(ua)) return "Safari";
    return "Desconocido";
  }

  function isMetricConnected(metric) {
    const connections = bleManager().connections;
    if (bleManager().simulator.isActive) return true;
    if (metric === "power") {
      return connections.TRAINER.status === "CONECTADO" ||
        connections.POWER.status === "CONECTADO";
    }
    if (metric === "heartRate") return connections.HRM.status === "CONECTADO";
    return connections.TRAINER.status === "CONECTADO" ||
      connections.CSC.status === "CONECTADO";
  }

  function refreshMetricQuality() {
    const status = document.getElementById("sensor-quality-status");
    const activeSignals = [];
    const staleSignals = [];
    const now = Date.now();

    Object.entries(metricIndicators).forEach(([metric, indicator]) => {
      const icon = document.getElementById(indicator.id);
      if (!icon) return;

      const connected = isMetricConnected(metric);
      const isFresh = connected &&
        metricSignalTimes[metric] !== null &&
        now - metricSignalTimes[metric] <= 5000;
      icon.classList.toggle("data-fresh", isFresh);
      icon.classList.toggle("data-stale", connected && !isFresh);

      if (!connected) return;
      const signalLabel = metric === "heartRate" ? "Pulso" : indicator.label;
      if (isFresh) {
        activeSignals.push(signalLabel);
        icon.title = `${signalLabel}: conectado, datos recientes`;
      } else {
        staleSignals.push(signalLabel);
        icon.title = `${signalLabel}: conectado, sin datos recientes`;
      }
      icon.setAttribute("aria-label", icon.title);
    });

    if (!status) return;
    if (!state.isSessionActive) {
      status.textContent = "La señal de los sensores se comprueba durante la sesión.";
      status.dataset.quality = "";
    } else if (staleSignals.length > 0) {
      status.textContent = `Sin datos recientes: ${staleSignals.join(", ")}.`;
      status.dataset.quality = "warning";
    } else if (activeSignals.length > 0) {
      status.textContent = `Señal correcta: ${activeSignals.join(", ")}.`;
      status.dataset.quality = "good";
    } else {
      status.textContent = "Sin sensores conectados; conecta sensores o activa el Rodillo Virtual.";
      status.dataset.quality = "warning";
    }
  }

  function onMetricReceived(metric) {
    if (!(metric in metricSignalTimes)) return;
    metricSignalTimes[metric] = Date.now();
    refreshMetricQuality();
  }

  function resetMetricQuality() {
    Object.keys(metricSignalTimes).forEach((metric) => {
      metricSignalTimes[metric] = null;
    });
    refreshMetricQuality();
  }

  function startMetricQualityMonitoring() {
    if (metricQualityInterval !== null) {
      clearInterval(metricQualityInterval);
    }
    refreshMetricQuality();
    metricQualityInterval = setInterval(refreshMetricQuality, 1000);
  }

  function stopMetricQualityMonitoring() {
    if (metricQualityInterval !== null) {
      clearInterval(metricQualityInterval);
      metricQualityInterval = null;
    }
    refreshMetricQuality();
  }

  // --- BLUETOOTH CONNECTION CENTER ---
  function syncBluetoothScreenStatus() {
    const hasBluetooth = !!navigator.bluetooth;
    const iosWithoutWebBle =
      isIosDevice() &&
      !IOS_WEB_BLE_BROWSER.test(navigator.userAgent || "") &&
      !hasBluetooth;
    setElDisplay(
      "bluetooth-support-warning",
      hasBluetooth || iosWithoutWebBle ? "none" : "block",
    );
    setElDisplay("ios-webble-warning", iosWithoutWebBle ? "block" : "none");

    for (const type in bleManager().connections) {
      const conn = bleManager().connections[type];
      const card = document.getElementById(`sensor-${type}`);
      const label = document.getElementById(`status-label-${type}`);
      const btn = document.getElementById(`btn-connect-${type}`);

      // Ocultar o deshabilitar el sensor TRAINER si estamos en modo TRADITIONAL
      if (type === "TRAINER") {
        if (state.currentMode === "TRADITIONAL") {
          if (card) card.style.display = "none"; // Ocultar toda la tarjeta del rodillo
          continue;
        }
        if (card) card.style.display = "";
      }

      if (!hasBluetooth && btn) {
        btn.disabled = true;
        btn.textContent = t("notSupported");
      }

      if (conn.status === "CONECTADO") {
        card.className = "glass-card sensor-card connected";
        label.textContent = t("connectedPrefix", { name: conn.name });
        btn.textContent = t("disconnectBtn");
        btn.className = "btn btn-danger btn-sm";
      } else if (conn.status === "BUSCANDO" || conn.status === "CONECTANDO") {
        card.className = "glass-card sensor-card disconnected";
        label.textContent = t("connectingStatus");
        btn.textContent = t("searchingBtn");
        btn.disabled = true;
      } else {
        card.className = "glass-card sensor-card disconnected";
        label.textContent = t("disconnectedStatus");
        btn.textContent = t("connectBtn");
        btn.className = "btn btn-dark btn-sm";
        btn.disabled = false;
      }
    }

    // Update virtual button active style
    if (bleManager().simulator.isActive) {
      document.getElementById("btn-toggle-sim").textContent =
        t("deactivateVirtualRoller");
      document.getElementById("btn-toggle-sim").className = "btn btn-danger";
    } else {
      document.getElementById("btn-toggle-sim").textContent =
        t("activateVirtualRoller");
      document.getElementById("btn-toggle-sim").className = "btn btn-secondary";
    }

    // Show hints for last connected devices
    const lastTrainer = localStorage.getItem("rodilloint_lastTrainerName");
    const lastHrm = localStorage.getItem("rodilloint_lastHrmName");
    const trainerLabel = document.getElementById("status-label-TRAINER");
    const hrmLabel = document.getElementById("status-label-HRM");
    if (
      lastTrainer &&
      bleManager().connections.TRAINER.status === "DESCONECTADO" &&
      trainerLabel
    ) {
      trainerLabel.textContent = `Último: ${lastTrainer} (pulsa Conectar)`;
    }
    if (
      lastHrm &&
      bleManager().connections.HRM.status === "DESCONECTADO" &&
      hrmLabel
    ) {
      hrmLabel.textContent = `Último: ${lastHrm} (pulsa Conectar)`;
    }

    syncDashboardSensorStatus();

    const diagnostics = document.getElementById("ble-diagnostics");
    if (diagnostics?.open) refreshBleDiagnostics();
  }

  function refreshBleDiagnostics() {
    const setText = (id, value) => {
      const el = document.getElementById(id);
      if (el) el.textContent = value;
    };
    const connections = bleManager().connections;
    setText("ble-diag-browser", describeBrowser());
    setText(
      "ble-diag-secure",
      window.isSecureContext ? "Sí (HTTPS o localhost)" : "No (usa HTTPS)",
    );
    setText(
      "ble-diag-api",
      navigator.bluetooth ? "Disponible" : "No disponible",
    );
    const zw = (typeof zwiftClickConnections !== "undefined" && zwiftClickConnections)
      ? zwiftClickConnections : null;
    const zwText = zw
      ? `CLICK_L: ${zw.LEFT?.status || "DESCONECTADO"}${zw.LEFT?.device?.name ? ` (${zw.LEFT.device.name})` : ""} · CLICK_R: ${zw.RIGHT?.status || "DESCONECTADO"}${zw.RIGHT?.device?.name ? ` (${zw.RIGHT.device.name})` : ""}`
      : "CLICK_L: ? · CLICK_R: ?";
    setText(
      "ble-diag-sensors",
      Object.keys(connections)
        .map((type) => `${type}: ${connections[type].status}`)
        .join(" · ") + " · " + zwText,
    );
    setText(
      "ble-diag-last-error",
      lastBleError
        ? `${lastBleError.name}: ${lastBleError.message} (${lastBleError.at.toLocaleTimeString("es-ES")})`
        : t("noErrors"),
    );
    void refreshBlePermission();
  }

  async function refreshBlePermission() {
    const el = document.getElementById("ble-diag-permission");
    if (!el) return;
    if (!navigator.permissions?.query) {
      el.textContent = "No consultable en este navegador";
      return;
    }
    try {
      const status = await navigator.permissions.query({ name: "bluetooth" });
      const labels = {
        granted: "Concedido",
        denied: "Bloqueado",
        prompt: "Pendiente de pedir",
      };
      el.textContent = labels[status.state] || status.state;
    } catch {
      el.textContent = "No consultable en este navegador";
    }
  }

  function buildBleReport() {
    const connections = bleManager().connections;
    const sensors = Object.keys(connections)
      .map((type) => {
        const conn = connections[type];
        return `  ${type}: ${conn.status}${conn.name ? ` (${conn.name})` : ""}`;
      })
      .join("\n");
    const zw = (typeof zwiftClickConnections !== "undefined" && zwiftClickConnections)
      ? zwiftClickConnections : null;
    const zwSensors = zw
      ? [
          `  CLICK_L: ${zw.LEFT?.status || "DESCONECTADO"}${zw.LEFT?.device?.name ? ` (${zw.LEFT.device.name})` : ""}${zw.LEFT?.device?.id ? ` [id:${zw.LEFT.device.id.slice(0, 8)}]` : ""}`,
          `  CLICK_R: ${zw.RIGHT?.status || "DESCONECTADO"}${zw.RIGHT?.device?.name ? ` (${zw.RIGHT.device.name})` : ""}${zw.RIGHT?.device?.id ? ` [id:${zw.RIGHT.device.id.slice(0, 8)}]` : ""}`,
        ].join("\n")
      : "  CLICK_L: ?\n  CLICK_R: ?";
    const errorText = lastBleError
      ? `${lastBleError.name}: ${lastBleError.message} (${lastBleError.at.toLocaleString("es-ES")})`
      : t("noErrors");
    return [
      "RodilloInt · Diagnóstico Bluetooth",
      `Fecha: ${new Date().toLocaleString("es-ES")}`,
      `Navegador: ${describeBrowser()}`,
      `User-Agent: ${navigator.userAgent}`,
      `Conexión segura: ${window.isSecureContext ? "Sí" : "No"}`,
      `Web Bluetooth: ${navigator.bluetooth ? "Disponible" : "No disponible"}`,
      `getDevices(): ${navigator.bluetooth?.getDevices ? "Disponible" : "No disponible"}`,
      `Mostrar todos los dispositivos: ${bleManager().shouldShowAllBleDevices?.() ? "Sí" : "No"}`,
      "Sensores:",
      sensors,
      zwSensors,
      `Último error: ${errorText}`,
    ].join("\n");
  }

  function initBleDiagnostics() {
    const details = document.getElementById("ble-diagnostics");
    if (!details || details.dataset.ready === "1") return;
    details.dataset.ready = "1";

    const showAll = document.getElementById("ble-diag-show-all");
    if (showAll) {
      showAll.checked = !!bleManager().shouldShowAllBleDevices?.();
      showAll.addEventListener("change", () => {
        bleManager().setShowAllBleDevices?.(showAll.checked);
        refreshBleDiagnostics();
        showToast(
          showAll.checked
            ? "Se mostrarán todos los dispositivos al conectar."
            : "Filtro de dispositivos restaurado.",
          "info",
          3000,
        );
      });
    }

    details.addEventListener("toggle", () => {
      if (details.open) refreshBleDiagnostics();
    });

    document
      .getElementById("btn-copy-ble-diag")
      ?.addEventListener("click", async () => {
        const status = document.getElementById("ble-diag-copy-status");
        const report = buildBleReport();
        let copied = false;
        try {
          await navigator.clipboard.writeText(report);
          copied = true;
        } catch {
          const area = document.createElement("textarea");
          area.value = report;
          area.style.position = "fixed";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.select();
          try {
            copied = document.execCommand("copy");
          } catch {
            copied = false;
          }
          area.remove();
        }
        if (status) {
          status.textContent = copied
            ? "Informe copiado."
            : "No se pudo copiar automáticamente.";
          setTimeout(() => {
            status.textContent = "";
          }, 4000);
        }
      });

    refreshBleDiagnostics();
  }

  async function triggerBleConnection(type) {
    const conn = bleManager().connections[type];
    // Los mandos Zwift Click tienen sus propios listeners; el delegado de
    // `btn-connect-*` también les llega, pero no son sensores de este gestor.
    if (!conn) return;
    if (conn.status === "CONECTADO") {
      bleManager().disconnectDevice(type);
      // Clear saved name if user manually disconnects
      if (type === "TRAINER")
        localStorage.removeItem("rodilloint_lastTrainerName");
      if (type === "HRM") localStorage.removeItem("rodilloint_lastHrmName");
      syncBluetoothScreenStatus();
    } else {
      try {
        showRadarOverlay(type);
        const name = await bleManager().connectDevice(type);
        hideRadarOverlay();
        // Save name of last successfully connected device
        if (type === "TRAINER" && name)
          localStorage.setItem("rodilloint_lastTrainerName", name);
        if (type === "HRM" && name)
          localStorage.setItem("rodilloint_lastHrmName", name);
        syncBluetoothScreenStatus();
      } catch (e) {
        console.error(e);
        lastBleError = {
          name: e?.name || "Error",
          message: e?.message || String(e),
          at: new Date(),
        };
        hideRadarOverlay();
        syncBluetoothScreenStatus();
        showToast(describeBleError(e), "error", 8000);
      }
    }
  }

  function describeBleError(error) {
    const name = error?.name || "";
    const raw = String(error?.message || "");
    if (/cancel/i.test(raw)) return "Conexión cancelada.";
    if (name === "SecurityError" || /secure|https/i.test(raw)) {
      return "Web Bluetooth necesita HTTPS. Abre la app con una dirección https:// (o desde Bluefy en una web HTTPS).";
    }
    if (name === "NotFoundError") {
      return "No se encontró ningún dispositivo. Si es el rodillo, pedalea unos segundos para despertarlo y vuelve a intentarlo.";
    }
    if (name === "NotAllowedError") {
      return "El navegador bloqueó el acceso Bluetooth. Revisa el permiso y vuelve a pulsar Conectar.";
    }
    return raw || "No se pudo conectar el dispositivo.";
  }

  function showRadarOverlay(type) {
    const labelMap = {
      TRAINER: "Rodillo Inteligente FTMS",
      HRM: "Pulsómetro BPM",
      POWER: "Sensor de Potencia (Watts)",
      CSC: "Sensor de Velocidad/Cadencia",
    };
    const hintMap = {
      TRAINER:
        "Si no aparece, pedalea unos segundos para despertar el rodillo.",
      HRM: "Humedece las bandas del pulsómetro y acércalo al dispositivo.",
      POWER: "Pedalea unos segundos para despertar el sensor de potencia.",
      CSC: "Gira las bielas o la rueda para despertar el sensor.",
    };
    document.getElementById("radar-scan-title").textContent =
      `Buscando ${labelMap[type]}...`;
    const hint = document.getElementById("radar-scan-hint");
    if (hint) hint.textContent = hintMap[type] || "";
    document.getElementById("radar-scan-overlay").className = "radar-overlay active";
  }
  function hideRadarOverlay() {
    document.getElementById("radar-scan-overlay").className = "radar-overlay";
  }

  function onStatusChanged(type, status) {
    syncBluetoothScreenStatus();
    syncZwiftClickHudStatus();

    // Sincronizar workout status icons (mapeando tipos BLE a IDs de interfaz en workout)
    let targetIds = [`indicator-${type}`];
    if (type === "POWER") targetIds.push("indicator-PWR");
    if (type === "HRM") targetIds.push("indicator-HR");
    if (type === "CSC") {
      targetIds.push("indicator-CAD");
      targetIds.push("indicator-SPD");
    }
    if (type === "TRAINER") {
      targetIds.push("indicator-SPD");
    }

    targetIds.forEach((id) => {
      const icon = document.getElementById(id);
      if (icon) {
        const label =
          id === "indicator-PWR"
            ? "Potencia"
            : id === "indicator-HR"
              ? "Pulso"
              : id === "indicator-CAD"
                ? "Cadencia"
                : id === "indicator-SPD"
                  ? "Velocidad"
                  : type;
        const isConnected = bleManager().simulator.isActive || status === "CONECTADO";
        const canReconnect = !isConnected && status === "DESCONECTADO";
        icon.title = `${label}: ${
          isConnected
            ? "conectado"
            : status === "CONECTANDO" || status === "BUSCANDO"
              ? "conectando"
              : "desconectado"
        }${canReconnect ? ". Pulsa para conectar" : ""}`;
        icon.setAttribute("aria-label", icon.title);
        icon.setAttribute("aria-disabled", String(!canReconnect));
        icon.tabIndex = canReconnect ? 0 : -1;
        icon.classList.toggle("reconnect-available", canReconnect);

        // Si el simulador está activo, forzamos el estado activo (verde)
        if (bleManager().simulator.isActive) {
          icon.className = "indicator-icon active";
        } else if (status === "CONECTADO") {
          icon.className = "indicator-icon active";
        } else if (status === "CONECTANDO" || status === "BUSCANDO") {
          icon.className = "indicator-icon connecting";
        } else if (status === "DESCONECTADO") {
          icon.className = "indicator-icon disconnected";
        } else {
          icon.className = "indicator-icon";
        }
      }
    });
    refreshMetricQuality();
  }

  function syncDashboardSensorStatus() {
    const btn = document.getElementById("btn-dashboard-sensors");
    if (!btn) return;

    const connections = bleManager().connections;
    const hasAnyConnected =
      connections.TRAINER.status === "CONECTADO" ||
      connections.HRM.status === "CONECTADO" ||
      connections.POWER.status === "CONECTADO" ||
      connections.CSC.status === "CONECTADO";

    const hasAnyConnecting =
      connections.TRAINER.status === "CONECTANDO" ||
      connections.TRAINER.status === "BUSCANDO" ||
      connections.HRM.status === "CONECTANDO" ||
      connections.HRM.status === "BUSCANDO" ||
      connections.POWER.status === "CONECTANDO" ||
      connections.POWER.status === "BUSCANDO" ||
      connections.CSC.status === "CONECTANDO" ||
      connections.CSC.status === "BUSCANDO";

    btn.classList.remove("connected", "connecting");
    if (hasAnyConnected) {
      btn.classList.add("connected");
      btn.title = "Sensores: alguno conectado";
      btn.setAttribute("aria-label", "Sensores: alguno conectado");
    } else if (hasAnyConnecting) {
      btn.classList.add("connecting");
      btn.title = "Sensores: conectando...";
      btn.setAttribute("aria-label", "Sensores: conectando...");
    } else {
      btn.title = "Sensores: sin conectar";
      btn.setAttribute("aria-label", "Sensores: sin conectar");
    }

    const openConnections = () => {
      if (typeof window._navigateTo === "function") {
        window._navigateTo("connections");
      }
    };

    btn.onclick = openConnections;
    btn.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openConnections();
      }
    };
  }

  function syncZwiftClickHudStatus() {
    // Indicador único para dos pucks BLE independientes.
    const sides = [zwiftClickConnections.LEFT, zwiftClickConnections.RIGHT];
    const icon = document.getElementById("indicator-ZWIFT-CLICK");
    if (!icon) return;
    const connectedCount = sides.filter((c) => c && c.status === "CONECTADO").length;
    const connecting = connectedCount === 0 && sides.some((c) => c && (c.status === "CONECTANDO" || c.status === "BUSCANDO"));
    const anyDisconnected = sides.some((c) => !c || c.status === "DESCONECTADO");
    const canReconnect = anyDisconnected && !connecting;
    icon.className = "indicator-icon" +
      (connectedCount > 0 ? " active" : connecting ? " connecting" : " disconnected");
    icon.classList.toggle("reconnect-available", canReconnect);
    const statusText =
      connectedCount === 2 ? "2/2 conectados" :
      connectedCount === 1 ? "1/2 conectado" :
      connecting ? "conectando" : "desconectado";
    icon.title = `Mandos Zwift Click: ${statusText}${canReconnect ? ". Pulsa para conectar" : ""}`;
    icon.setAttribute("aria-label", icon.title);
    icon.setAttribute("aria-disabled", String(!canReconnect));
    icon.tabIndex = canReconnect ? 0 : -1;
  }

  function initSensorReconnectControls() {
    const sensorButtons = {
      "indicator-PWR": "POWER",
      "indicator-HR": "HRM",
      "indicator-CAD": "CSC",
      "indicator-SPD": "CSC",
      "indicator-ZWIFT-CLICK": "CLICK",
    };

    Object.entries(sensorButtons).forEach(([id, type]) => {
      const icon = document.getElementById(id);
      if (!icon) return;
      const connect = (event) => {
        event.preventDefault();
        event.stopPropagation();

        // Los mandos Zwift Click usan su propia conexión BLE (dos pucks independientes).
        if (id === "indicator-ZWIFT-CLICK") {
          // Conecta el primer lado desconectado (LEFT primero, luego RIGHT).
          const nextSide = !zwiftClickConnections.LEFT || zwiftClickConnections.LEFT.status === "DESCONECTADO"
            ? "LEFT"
            : !zwiftClickConnections.RIGHT || zwiftClickConnections.RIGHT.status === "DESCONECTADO"
              ? "RIGHT"
              : null;
          if (!nextSide) return;
          if (typeof window.connectZwiftClick === "function") {
            void window.connectZwiftClick(nextSide);
          }
          return;
        }

        const trainerDisconnected =
          (id === "indicator-PWR" || id === "indicator-SPD") &&
          bleManager().connections.TRAINER.device &&
          bleManager().connections.TRAINER.status === "DESCONECTADO";
        const connectionType = trainerDisconnected ? "TRAINER" : type;
        if (bleManager().connections[connectionType]?.status !== "DESCONECTADO") return;
        void triggerBleConnection(connectionType);
      };
      icon.addEventListener("click", connect);
      icon.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        connect(event);
      });
      icon.setAttribute("aria-disabled", "true");
      icon.tabIndex = -1;
    });
  }

  window.syncZwiftClickHudStatus = syncZwiftClickHudStatus;

  return {
    syncBluetoothScreenStatus,
    syncDashboardSensorStatus,
    triggerBleConnection,
    onStatusChanged,
    onMetricReceived,
    refreshMetricQuality,
    resetMetricQuality,
    startMetricQualityMonitoring,
    stopMetricQualityMonitoring,
    initSensorReconnectControls,
    initBleDiagnostics,
    refreshBleDiagnostics,
    syncZwiftClickHudStatus,
  };
}
