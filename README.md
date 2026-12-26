<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&color=gradient&customColorList=6,12,20&height=210&section=header&text=CyberMap%20%2B%20Dalli%20%F0%9F%9B%B0%EF%B8%8F&fontSize=54&fontColor=ffffff&animation=fadeIn&fontAlignY=36&desc=The%20whole%20planet%2C%20live%20on%20one%20map%20%E2%80%94%20with%20a%20chatbot%20co-pilot&descAlignY=58" width="100%" />

[![Node.js](https://img.shields.io/badge/Node.js-18+-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express-5-000000?style=for-the-badge&logo=express&logoColor=white)](https://expressjs.com)
[![Leaflet](https://img.shields.io/badge/Leaflet-1.9-199900?style=for-the-badge&logo=leaflet&logoColor=white)](https://leafletjs.com)
[![Public Data](https://img.shields.io/badge/Data-100%25%20Public-00e5ff?style=for-the-badge)](#-data-sources-public--legal-only)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow?style=for-the-badge)](LICENSE)

**Satellite imagery. Earthquakes. 10,000+ live flights. The ISS. Weather. Public cameras. Cyber-threat arcs.**
One dark, fast, full-screen world map — and **Dalli** 🛰️, a chatbot sitting beside it who actually controls the map.

</div>

---

## 📸 What it looks like

> A full-screen dark-cyber world map with a glass control panel (basemaps, layer toggles with live counts, stats cards, top earthquakes), glowing simulated threat arcs, clustered aircraft, a gold ISS marker with its ground footprint — and a floating **🛰️ Dalli** button bottom-right that opens a chat panel: *"show flights"*, *"where is the ISS?"*, *"weather in Bengaluru"*, *"satellite view"* — and the map obeys.

*(Run it locally and drop your screenshot at `docs/screenshot.png`.)*

## ✨ Features

### 🗺️ Three basemaps
- 🌑 **Dark Cyber** — CARTO dark tiles over OpenStreetMap
- 🛰️ **Satellite** — Esri World Imagery public tiles, zoom to street level
- 🌍 **NASA True-Color** — MODIS Terra daily imagery via NASA GIBS public WMTS

### 📡 Live data layers (toggleable, with counts)
- 🌋 **Earthquakes M4.5+** — USGS public GeoJSON, magnitude-sized markers, tsunami flags, top-6 panel with fly-to
- ✈️ **Live Flights** — OpenSky Network public states, heading-rotated ✈ markers, marker clustering, stride-sampled for speed
- 🛰️ **ISS Tracker** — live position/altitude/velocity + ground footprint circle, auto-refresh 15 s
- 🌦️ **City Weather** — Open-Meteo current conditions for 24 world cities as temperature pins
- 📷 **Public Cameras** — curated pins linking to legally-public webcams (NASA ISS Live, EarthCam Times Square/Niagara/Venice, Abbey Road…)
- ⚡ **Cyber Threat Arcs** — animated bezier arcs between world hubs, severity-coloured — **clearly-labelled simulation** for visualisation practice

### 🛰️ Dalli, the map chatbot
Rule-based + **data-aware**: Dalli reads live layer state and *controls the map* — toggles layers, switches basemaps, flies to cities (local index + OpenStreetMap Nominatim), fetches weather, and answers *"biggest earthquake?"*, *"how many flights?"*, *"where is the ISS?"* from real data. Quick-reply chips included. No AI API, no keys.

### ⚡ Efficiency by design
- Server-side **TTL cache + stale-while-revalidate + in-flight dedupe** per upstream (ISS 10 s → weather 15 min)
- **Gzip** responses, ETags, cache headers; one dependency (Express)
- Frontend: **canvas renderer**, marker clustering, lazy layer loading, staggered boot, stride-sampled flights

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Client["🖥️ Browser"]
        MAP["Leaflet map<br/>canvas + clustering"]
        DALLI["🛰️ Dalli chatbot<br/>rule-based, data-aware"]
    end
    subgraph Server["⚙️ Node + Express"]
        API["REST API<br/>/api/earthquakes · /flights · /iss<br/>/weather · /cameras · /threats"]
        CACHE["TTL cache + SWR<br/>gzip · dedupe"]
    end
    subgraph Public["🌐 Public data (no keys)"]
        USGS["USGS"] --- OSKY["OpenSky"] --- METEO["Open-Meteo"] --- ISS["wheretheiss.at"]
        TILES["Esri · NASA GIBS · CARTO tiles"]
    end
    MAP -->|fetch JSON| API
    DALLI -->|controls| MAP
    API --> CACHE --> USGS & OSKY & METEO & ISS
    MAP -->|tiles| TILES
```

## 🚀 Quick start

```bash
git clone https://github.com/siddtimo/cybermap-dalli.git
cd cybermap-dalli
npm install
npm start          # → http://localhost:3000
```

No API keys. No `.env`. No build step. (`npm run dev` for auto-reload, `npm test` for syntax checks.)

## 🔌 API

| Endpoint | What it returns | Cache |
|---|---|---|
| `GET /api/health` | Service status, uptime, cache size | — |
| `GET /api/earthquakes` | USGS M4.5+ past day, sorted by magnitude | 5 min |
| `GET /api/flights?limit=800` | OpenSky airborne flights (stride-sampled) + total | 60 s |
| `GET /api/iss` | ISS lat/lon/altitude/velocity/footprint | 10 s |
| `GET /api/weather?lat=&lon=&name=` | Open-Meteo current + next hours | 15 min |
| `GET /api/cities` | 24 curated world cities | static |
| `GET /api/cameras` | Curated public webcam links | static |
| `GET /api/threats` | **Simulated** threat arcs (deterministic hourly) | generated |
| `GET /api/layers` | Layer catalogue (frontend + Dalli source of truth) | static |
| `GET /api/stats` | Cache ages/TTLs | — |

Every response carries `cached`, `ageSec` (and `stale` when an upstream is down but cache saved you).

## 🌐 Data sources (public & legal only)

| Layer | Source | Access |
|---|---|---|
| Dark basemap | CARTO / OpenStreetMap | Public tiles |
| Satellite | Esri World Imagery | Public tiles |
| NASA imagery | NASA GIBS (MODIS Terra) | Public WMTS |
| Earthquakes | USGS | Public GeoJSON |
| Flights | OpenSky Network | Public anonymous API |
| ISS | wheretheiss.at | Public API |
| Weather | Open-Meteo | Public API, no key |
| Place search | OpenStreetMap Nominatim | Public API |
| Cameras | EarthCam / NASA / Abbey Road… | **Links to public pages only** |
| Threat arcs | Generated locally | **Simulation — not real intel** |

> 🔒 **Ethics note:** CyberMap uses only public, legal data. It does not access private cameras, bypass logins, or scrape restricted feeds. Threat arcs are simulated and labelled as such everywhere they appear.

## 🗂️ Project structure

```
cybermap-dalli/
├── server.js          # Express API + TTL/SWR cache + gzip + simulated threats
├── public/
│   ├── index.html     # dashboard shell + Dalli panel
│   ├── style.css      # dark cyber theme
│   ├── app.js         # Leaflet map, layers, clustering, search, stats
│   └── dalli.js       # 🛰️ Dalli chatbot (commands + live answers)
└── package.json       # one dependency: express
```

## 🛣️ Roadmap

- [ ] AIS ship tracking layer (public feeds) + day/night terminator overlay
- [ ] NASA FIRMS wildfire hotspots + GDACS disaster alerts
- [ ] WebSocket push for ISS/flights instead of polling
- [ ] Dalli upgrades: voice input, "brief me" world summary, anomaly alerts
- [ ] Deploy (Render/Railway/Fly) + PWA offline tiles for favourite regions
- [ ] Optional licensed threat-intel feed behind the same arc renderer

## 🤝 Contributing

PRs welcome — especially new **public** data layers and Dalli commands. Keep it public-data-only and label simulations honestly.

## 👤 Author

**Siddhartha Patel** — [@siddtimo](https://github.com/siddtimo) · [LinkedIn](https://www.linkedin.com/in/siddhartha-patel-b26109242)
Final-year B.E. CSE, BMSIT Bengaluru · AI steganography · full-stack · ML/CNNs

## 📄 License

[MIT](LICENSE) — built entirely on public data. Respect each source's terms & attribution.
