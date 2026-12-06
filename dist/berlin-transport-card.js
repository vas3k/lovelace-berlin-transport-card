// Berlin Transport Card

/*
 * Format the departure time as HH:MM from its timezone-aware timestamp.
 * Like the rest of the Home Assistant frontend, show the time in the browser's
 * time zone unless the user's profile is set to use the server's time zone.
 */
function formatDepartureTime(departure, hass) {
  const date = new Date(departure.timestamp);

  const options = {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    numberingSystem: "latn",
  };
  if (hass.locale?.time_zone === "server" && hass.config?.time_zone) {
    options.timeZone = hass.config.time_zone;
  }

  const parts = new Intl.DateTimeFormat("en-US", options).formatToParts(date);
  const part = (type) => parts.find((p) => p.type === type)?.value;
  return `${part("hour")}:${part("minute")}`;
}

const PRIME = "\u2032"; // &prime;
const NBSP = "\u00A0"; // &nbsp;

/*
 * Create an element with the given properties and children.
 *
 * Children that are not nodes are inserted as text nodes by Element.append(),
 * so values from the API are never parsed as HTML:
 * https://developer.mozilla.org/en-US/docs/Web/API/Element/append
 *
 * null, undefined, false and "" children are skipped, so optional parts can
 * be passed as `condition && child`.
 */
function createElement(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children.filter((c) => c != null && c !== false && c !== ""));
  return el;
}

const warningItem = (warning) =>
  createElement(
    "div",
    { className: "warning-item" },
    createElement("ha-icon", {
      icon: "mdi:alert-circle",
      className: "warning-icon",
    }),
    typeof warning === "object" ? warning.summary : warning,
  );

class BerlinTransportCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({
      mode: "open",
    });
  }

  /* This is called every time sensor is updated */
  set hass(hass) {
    this._hass = hass;

    const config = this.config;
    const maxEntries = config.max_entries || 10;
    const showStopName =
      config.show_stop_name || config.show_stop_name === undefined;
    const entityIds = config.entity ? [config.entity] : config.entities || [];
    const showCancelled =
      config.show_cancelled || config.show_cancelled === undefined;
    const showDelay = config.show_delay || config.show_delay === undefined;
    const showAbsoluteTime =
      config.show_absolute_time || config.show_absolute_time === undefined;
    const showRelativeTime =
      config.show_relative_time || config.show_relative_time === undefined;
    const includeWalkingTime =
      config.include_walking_time || config.include_walking_time === undefined;
    const showWarnings =
      config.show_warnings || config.show_warnings === undefined;

    const content = [];

    for (const entityId of entityIds) {
      const entity = hass.states[entityId];
      if (!entity) {
        content.push(
          createElement(
            "div",
            { className: "not-found" },
            `Entity ${entityId} not found.`,
          ),
        );
      } else {
        if (showStopName) {
          content.push(
            createElement(
              "div",
              { className: "stop" },
              entity.attributes.friendly_name,
            ),
          );
        }

        if (entity.state === "unavailable") {
          content.push(
            createElement(
              "div",
              { className: "not-found" },
              "No results due to API error.",
            ),
          );
        } else {
          const departures = (entity.attributes.departures || []).slice(
            0,
            maxEntries,
          );
          const warningCounts = {};
          const warningObjects = {};

          // Pre-process warnings: filter redundant and count occurrences
          departures.forEach((departure) => {
            if (departure.cancelled && !showCancelled) return;
            let warnings = departure.warnings || [];
            if (typeof warnings === "object" && !Array.isArray(warnings))
              warnings = [warnings];

            const seenInThisDeparture = new Set();
            warnings.forEach((w) => {
              const summary = typeof w === "object" ? w.summary : w;
              if (
                summary &&
                (summary.toLowerCase() === "trip canceled" ||
                  summary.toLowerCase() === "trip cancelled")
              )
                return;

              const id = typeof w === "object" ? w.id || w.summary : w;
              if (seenInThisDeparture.has(id)) return;
              seenInThisDeparture.add(id);

              warningCounts[id] = (warningCounts[id] || 0) + 1;
              warningObjects[id] = w;
            });
          });

          // Global warnings (appear in more than one line)
          const globalWarnings = Object.keys(warningCounts).filter(
            (id) => warningCounts[id] > 1,
          );
          const seenGlobalSummaries = new Set();
          const uniqueGlobalWarnings = globalWarnings.filter((id) => {
            const w = warningObjects[id];
            const summary = typeof w === "object" ? w.summary : w;
            if (seenGlobalSummaries.has(summary)) return false;
            seenGlobalSummaries.add(summary);
            return true;
          });

          if (showWarnings && uniqueGlobalWarnings.length > 0) {
            content.push(
              createElement(
                "div",
                { className: "warnings global-warnings" },
                ...uniqueGlobalWarnings.map((id) =>
                  warningItem(warningObjects[id]),
                ),
              ),
            );
          }

          const timetable = departures.map((departure) => {
            if (departure.cancelled && !showCancelled) return null;

            const delay = departure.delay === null ? `` : departure.delay / 60;
            const delayDiv =
              delay > 0
                ? createElement(
                    "div",
                    { className: "delay delay-pos" },
                    `+${delay}`,
                  )
                : createElement(
                    "div",
                    { className: "delay delay-neg" },
                    delay === 0 ? "+0" : delay,
                  );
            const currentDate = new Date().getTime();
            const timestamp = new Date(departure.timestamp).getTime();
            const walkingTime = includeWalkingTime
              ? departure.walking_time || 0
              : 0;
            const relativeTime =
              Math.round((timestamp - currentDate) / (1000 * 60)) - walkingTime;
            const relativeTimeDiv = createElement(
              "div",
              { className: "relative-time" },
              `${relativeTime}${PRIME}${NBSP}`,
            );

            let warnings = departure.warnings || [];
            if (typeof warnings === "object" && !Array.isArray(warnings))
              warnings = [warnings];

            // Filter: keep only if it's NOT a global warning and NOT a "Trip canceled" warning
            const localWarnings = warnings.filter((w) => {
              const summary = typeof w === "object" ? w.summary : w;
              if (
                summary &&
                (summary.toLowerCase() === "trip canceled" ||
                  summary.toLowerCase() === "trip cancelled")
              )
                return false;
              const id = typeof w === "object" ? w.id || w.summary : w;
              return warningCounts[id] === 1;
            });

            const warningsDiv =
              showWarnings &&
              localWarnings.length > 0 &&
              createElement(
                "div",
                { className: "warnings" },
                ...localWarnings.map(warningItem),
              );

            const cancelledClass = departure.cancelled
              ? "departure-cancelled"
              : "";

            const lineIcon = createElement(
              "div",
              { className: "line-icon" },
              departure.line_name,
            );
            // The CSSOM setter ignores invalid values, so no CSS injection
            lineIcon.style.backgroundColor = departure.color ?? "";

            return createElement(
              "div",
              { className: "departure" },
              createElement(
                "div",
                { className: `line ${cancelledClass}` },
                lineIcon,
              ),
              createElement(
                "div",
                { className: "direction" },
                createElement(
                  "div",
                  { className: cancelledClass },
                  departure.direction,
                ),
                warningsDiv,
              ),
              createElement(
                "div",
                { className: `time ${cancelledClass}` },
                showRelativeTime && relativeTimeDiv,
                showAbsoluteTime && formatDepartureTime(departure, hass),
                showDelay && delayDiv,
              ),
            );
          });

          content.push(
            createElement("div", { className: "departures" }, ...timetable),
          );
        }
      }
    }

    this.shadowRoot.getElementById("container").replaceChildren(...content);
  }

  get hass() {
    return this._hass;
  }

  /* This is called only when config is updated */
  setConfig(config) {
    if (!config.entity && !config.entities?.length) {
      throw new Error("You need to define entities");
    }

    const root = this.shadowRoot;
    if (root.lastChild) root.removeChild(root.lastChild);

    this.config = config;

    const card = document.createElement("ha-card");
    const content = document.createElement("div");
    const style = document.createElement("style");

    style.textContent = `
            ha-card {
                height: 100%;
                padding: 10px;
                line-height: 2em;
            }
            .container {
                height: 100%;
                overflow: hidden hidden;
                margin-bottom: -10px;
            }
            .stop {
                opacity: 0.6;
                text-align: left;
                padding: 10px 10px 10px 5px;
            }
            .departures {
                padding-bottom: 10px;
            }
            .departure {
                padding-top: 2px;
                padding-bottom: 10px;
                display: flex;
                flex-direction: row;
                flex-wrap: nowrap;
                align-items: flex-start;
                gap: 20px;
            }
            .departure-cancelled {
                text-decoration: line-through;
                filter: grayscale(50%);
            }
            .line {
                min-width: 70px;
                text-align: right;
            }
            .line-icon {
                display: inline-block;
                border-radius: 20px;
                padding: 7px 10px 5px;
                font-size: 120%;
                font-weight: 700;
                line-height: 1em;
                color: #FFFFFF;
                text-align: center;
            }
            .direction {
                align-self: center;
                flex-grow: 1;
                display: flex;
                flex-direction: column;
                justify-content: center;
            }
            .time {
                align-self: flex-start;
                font-weight: 700;
                line-height: 2em;
                padding-right: 10px;
                display: flex;
            }
            .delay {
               font-size: 70%;
               line-height: 2em;
               text-align: right;
               min-width: 2ch;
            }
            .delay-pos {
               color: #8B0000;
            }
            .delay-neg {
               color: #006400;
            }
            .relative-time {
               font-style: italic;
            }
            .warnings {
                display: flex;
                flex-direction: column;
                gap: 2px;
                padding-top: 5px;
            }
            .warning-item {
                font-size: 80%;
                line-height: 1.2em;
                color: var(--warning-color, #ff9800);
                display: flex;
                align-items: center;
                gap: 4px;
            }
            .warning-icon {
                --mdc-icon-size: 14px;
            }
            .global-warnings {
                padding-bottom: 10px;
                padding-left: 5px;
            }
        `;

    content.id = "container";
    content.className = "container";
    card.header = config.title;
    card.appendChild(style);
    card.appendChild(content);

    root.appendChild(card);
  }

  // The height of the card.
  getCardSize() {
    return 5;
  }

  // The rules for sizing your card in the grid in sections view
  getGridOptions() {
    return {
      rows: 5,
    };
  }

  static getConfigElement() {
    return document.createElement("berlin-transport-card-editor");
  }

  static getStubConfig() {
    return {
      show_stop_name: true,
      max_entries: 10,
      entities: [],
      show_cancelled: true,
      show_delay: true,
      show_absolute_time: true,
      show_relative_time: true,
      include_walking_time: false,
      show_warnings: true,
    };
  }
}

class BerlinTransportCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({
      mode: "open",
    });
    this._valueChanged = this._valueChanged.bind(this);
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) this._form.hass = hass;
  }

  get hass() {
    return this._hass;
  }

  _computeLabel(field) {
    const labels = {
      entities: "Stops",
      show_stop_name: "Show stop name",
      max_entries: "Maximum departures",
      show_cancelled: "Show cancelled departures",
      show_delay: "Show delay",
      show_absolute_time: "Show absolute time of departures",
      show_relative_time: "Show relative time of departures",
      include_walking_time:
        "Subtract walking time from relative time of departures",
      show_warnings: "Show warnings (e.g. service disruptions)",
    };

    return labels[field.name] ? labels[field.name] : field.name;
  }

  setConfig(config) {
    this.config = config;

    // Reuse the form so inputs keep focus while the user is typing
    if (this._form) {
      this._form.data = this.config;
      return;
    }

    const form = document.createElement("ha-form");
    form.data = this.config;
    form.hass = this.hass;
    form.schema = [
      {
        name: "entities",
        label: "Haltestelle",
        selector: {
          entity: {
            filter: { integration: "berlin_transport" },
            multiple: true,
          },
        },
      },
      { name: "show_stop_name", selector: { boolean: {} } },
      {
        name: "max_entries",
        selector: { number: { min: 1, max: 100, mode: "box" } },
      },
      { name: "show_cancelled", selector: { boolean: {} } },
      { name: "show_delay", selector: { boolean: {} } },
      { name: "show_absolute_time", selector: { boolean: {} } },
      { name: "show_relative_time", selector: { boolean: {} } },
      { name: "include_walking_time", selector: { boolean: {} } },
      { name: "show_warnings", selector: { boolean: {} } },
    ];
    form.computeLabel = this._computeLabel;
    form.addEventListener("value-changed", this._valueChanged);
    this._form = form;
    this.shadowRoot.appendChild(form);
  }

  _valueChanged(evt) {
    this.config = evt.detail.value;

    const event = new Event("config-changed", {
      bubbles: true,
      composed: true,
    });
    event.detail = { config: this.config };
    this.dispatchEvent(event);
  }
}

if (!customElements.get("berlin-transport-card")) {
  customElements.define("berlin-transport-card", BerlinTransportCard);
}
if (!customElements.get("berlin-transport-card-editor")) {
  customElements.define(
    "berlin-transport-card-editor",
    BerlinTransportCardEditor,
  );
}

console.info(
  "%c  BERLIN-TRANSPORT-CARD  %c Loaded ",
  "color: white; background: #000000; font-weight: 700;",
  "color: #000000; background: white; font-weight: 700;",
);

window.customCards = window.customCards || [];
if (!window.customCards.some((card) => card.type === "berlin-transport-card")) {
  window.customCards.push({
    type: "berlin-transport-card",
    name: "Berlin Transport Card",
    preview: false,
    description:
      "Card for Berlin (BVG) and Brandenburg (VBB) transport integration",
    documentationURL: "https://github.com/vas3k/lovelace-berlin-transport-card",
  });
}
