/* 🛰️ Dalli — rule-based, data-aware map chatbot.
   Answers from live CyberMap state, controls layers/basemap, flies to
   cities, and fetches weather. No external AI API, no keys, works offline-ish. */
"use strict";
(() => {
  const fab = document.querySelector("#dalliFab"), panel = document.querySelector("#dalli"),
        log = document.querySelector("#dalliLog"), form = document.querySelector("#dalliForm"),
        input = document.querySelector("#dalliInput"), chips = document.querySelector("#dalliChips");
  const CM = window.CyberMap;
  let greeted = false;

  const open = (v) => { panel.hidden = !v; fab.style.display = v ? "none" : "flex";
    if (v && !greeted) { greeted = true;
      say("Hey, I'm Dalli 🛰️ — your map co-pilot!\nAsk me to show/hide layers, find the ISS, check weather, or fly somewhere.\nTry: “show flights”, “where is the ISS?”, “weather in Bengaluru”, “satellite view”.");
    } if (v) input.focus(); };
  fab.addEventListener("click", () => open(true));
  document.querySelector("#dalliClose").addEventListener("click", () => open(false));

  function say(text, me = false) {
    const d = document.createElement("div");
    d.className = "msg " + (me ? "me" : "bot"); d.textContent = text;
    log.appendChild(d); log.scrollTop = log.scrollHeight;
  }
  ["Show flights ✈️", "Where is the ISS? 🛰️", "Biggest earthquake?", "Weather in Bengaluru", "Satellite view", "Help"].forEach((c) => {
    const b = document.createElement("button"); b.type = "button"; b.textContent = c;
    b.addEventListener("click", () => handle(c.replace(/[^\p{L}\p{N} ?]/gu, "").trim()));
    chips.appendChild(b);
  });

  const LAYER_WORDS = { quake: "quakes", earthquake: "quakes", flight: "flights", plane: "flights",
    iss: "iss", station: "iss", weather: "weather", camera: "cameras", webcam: "cameras",
    threat: "threats", cyber: "threats", attack: "threats" };
  const layerOf = (t) => { for (const [w, id] of Object.entries(LAYER_WORDS)) if (t.includes(w)) return id; return null; };

  async function handle(raw) {
    const text = raw.trim(); if (!text) return;
    say(text, true);
    const t = text.toLowerCase();
    try { say(await reply(t, text)); }
    catch { say("Hmm, that data source hiccuped 😅 Try again in a few seconds."); }
  }

  async function reply(t, raw) {
    // layer toggles
    const layer = layerOf(t);
    if (layer && /\b(show|turn on|enable|display|add)\b/.test(t)) { await CM.toggleLayer(layer, true); return `Done ✅ ${layer} layer is ON. Count: ${CM.counts[layer] ?? "loading…"}`; }
    if (layer && /\b(hide|turn off|disable|remove)\b/.test(t)) { await CM.toggleLayer(layer, false); return `Hidden 🙈 ${layer} layer is OFF.`; }
    // basemaps
    if (t.includes("satellite")) { CM.setBasemap("satellite"); return "🛰️ Satellite imagery (Esri World Imagery) — zoom in, it's gorgeous."; }
    if (t.includes("nasa") || t.includes("true color") || t.includes("true-color")) { CM.setBasemap("nasa"); return "🌍 NASA MODIS true-color from yesterday — real Earth, daily."; }
    if (t.includes("dark")) { CM.setBasemap("dark"); return "🌑 Dark cyber basemap restored."; }
    // ISS
    if (t.includes("iss") || t.includes("space station")) {
      await CM.toggleLayer("iss", true);
      const s = CM.data.iss;
      if (!s) return "ISS layer is on — give it a second to lock on 🛰️";
      CM.map.flyTo([s.lat, s.lon], 4);
      return `🛰️ ISS is over ${s.lat.toFixed(1)}°, ${s.lon.toFixed(1)}° at ${Math.round(s.altitudeKm)} km, moving ${Math.round(s.velocityKmh).toLocaleString()} km/h (${s.visibility}). Flying you there!`;
    }
    // earthquakes
    if (t.includes("earthquake") || t.includes("quake")) {
      await CM.toggleLayer("quakes", true);
      const qs = CM.data.quakes || [];
      if (!qs.length) return "No M4.5+ earthquakes in the last 24h (USGS). Quiet planet 🎉";
      const top = qs[0];
      if (t.includes("biggest") || t.includes("largest") || t.includes("strongest")) {
        CM.map.flyTo([top.lat, top.lon], 6);
        return `🌋 Biggest in 24h: M${top.mag} — ${top.place}, depth ${top.depthKm} km. Total M4.5+: ${qs.length}.`;
      }
      return `🌋 ${qs.length} earthquakes M4.5+ in the last 24h (USGS). Biggest: M${top.mag} at ${top.place}.`;
    }
    // flights
    if (t.includes("flight") || t.includes("plane")) {
      await CM.toggleLayer("flights", true);
      const f = CM.data.flights;
      return f ? `✈️ ${f.totalAirborne.toLocaleString()} aircraft airborne right now (OpenSky public). Showing ${f.count} clustered on the map for speed — zoom in to split clusters.` : "Flights layer on ✈️";
    }
    // cameras
    if (t.includes("camera") || t.includes("webcam")) {
      await CM.toggleLayer("cameras", true);
      return `📷 ${CM.counts.cameras ?? ""} public cameras pinned — click one for its public feed (EarthCam, NASA ISS live, Abbey Road…). Public links only, no private feeds.`;
    }
    // threats
    if (t.includes("threat") || t.includes("cyber") || t.includes("attack")) {
      await CM.toggleLayer("threats", true);
      return `⚡ ${CM.counts.threats ?? ""} threat arcs shown — these are SIMULATED for visualisation practice, not real attack intel. Real feeds need licensed threat-intel APIs.`;
    }
    // weather in <place>
    const wm = t.match(/weather(?: in| at)?\s+(.+)/);
    if (wm) {
      const place = wm[1].replace(/[?.!]+$/, "").trim();
      const hit = await CM.flyToCity(place);
      if (!hit) return `Couldn't find “${place}” 🤔 Try a city name.`;
      const j = await (await fetch(`/api/weather?lat=${hit.lat}&lon=${hit.lon}`)).json();
      const c = j.weather.current;
      return `🌦️ ${hit.name}: ${c.temperature_2m}°C (feels ${c.apparent_temperature}°C), humidity ${c.relative_humidity_2m}%, wind ${c.wind_speed_10m} km/h. (Open-Meteo)`;
    }
    // fly / go to <place>
    const fm = t.match(/(?:fly to|go to|show me|take me to)\s+(.+)/);
    if (fm) {
      const hit = await CM.flyToCity(fm[1].replace(/[?.!]+$/, "").trim());
      return hit ? `✈️ Flying to ${hit.name} (${hit.lat.toFixed(2)}, ${hit.lon.toFixed(2)})` : "Couldn't find that place 🤔";
    }
    // stats / layers / sources
    if (t.includes("stat") || t.includes("how many")) {
      const c = CM.counts;
      return `📊 Right now: ${c.quakes ?? "…"} quakes M4.5+, ${CM.data.flights?.totalAirborne?.toLocaleString() ?? "…"} flights airborne, ISS ${CM.data.iss ? "tracked live" : "loading"}, ${c.threats ?? "…"} simulated threat arcs.`;
    }
    if (t.includes("layer") || t.includes("source") || t.includes("data")) {
      return "🗂️ Layers & public sources:\n🌑 Dark (CARTO/OSM) · 🛰️ Satellite (Esri) · 🌍 NASA MODIS\n🌋 Earthquakes (USGS) · ✈️ Flights (OpenSky) · 🛰️ ISS (wheretheiss.at)\n🌦️ Weather (Open-Meteo) · 📷 Public cameras (links) · ⚡ Threat arcs (simulated)";
    }
    if (t.includes("who are you") || t.includes("your name")) return "I'm Dalli 🛰️ — a tiny rule-based co-pilot living beside the map. I read live layer data and can control the map for you. No cloud AI, no keys, just vibes + JavaScript.";
    if (/\b(hi|hello|hey|namaste)\b/.test(t)) return "Hey! 👋 Ask me: “show flights”, “where is the ISS?”, “weather in Tokyo”, “satellite view”, or “help”.";
    if (t.includes("thank")) return "Anytime 🫶 — that's what co-pilots are for.";
    if (t.includes("help") || t.includes("what can you")) {
      return "I can:\n• Show/hide layers — “show flights”, “hide threats”\n• Basemaps — “satellite view”, “NASA view”, “dark view”\n• Live answers — “where is the ISS?”, “biggest earthquake?”, “how many flights?”\n• Weather — “weather in Bengaluru”\n• Travel — “fly to Tokyo”";
    }
    return `I didn't quite get “${raw}” 🤔 Try “help” — or ask about flights, earthquakes, ISS, weather, cameras, or a city.`;
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); const v = input.value; input.value = ""; handle(v); });
  window.Dalli = { open, say, handle };
})();
