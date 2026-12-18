# CrashToCare

Emergency hospital routing web application for All-India trauma center discovery. Built for the "golden hour" — the critical first 60 minutes after traumatic injury when prompt medical intervention dramatically improves survival rates.

## Features

### Core Routing & Discovery
- **Interactive Map** — Leaflet 1.9.4 centered on India, with OpenStreetMap tiles
- **Incident Location Input** — Address search via Nominatim geocoding (auto-appends "India" for accuracy)
- **Current Location** — Browser Geolocation API to center map on user GPS
- **Quick Location Buttons** — Kolkata, Mumbai, Delhi, Bengaluru, Chennai
- **Haversine Distance + ETA** — Great-circle distance with 20 km/h speed estimate for travel time
- **Results Panel** — Sorted by distance, shows ICU/CCU/General bed counts, distance, and ETA
- **Accident Heatmap** — Visualizes accident clusters across India (60 accidents, 5 clusters)
- **SOS Relay** — Offline Bluetooth/WebRTC mesh for SOS relay (sendSOSRelay, getConnectedPeerCount)

### CrashToCare Brand
- **Crash Detection** — 4.2g accelerometer threshold + GPS speed monitoring (50Hz)
- **Detection Modes**: 'car' (auto SOS after 60s) / 'phone' (manual SOS button)
- **Emergency Sequence** — 60s countdown with beeps every 10s, fake dialing UI, SMS popup

### Hospital Data (137 entries)
- **28 States/UTs** covered across India
- **68 hospitals in West Bengal** (primary focus per requirements)
- **69 hospitals from 27 other states**: Delhi, Maharashtra, Kerala, Tamil Nadu, Karnataka, Gujarat, Uttar Pradesh, Bihar, Rajasthan, Punjab, Haryana, Uttarakhand, Chhattisgarh, Madhya Pradesh, Telangana, Andhra Pradesh, Assam, Odisha, Jharkhand, Goa, Himachal Pradesh, Jammu & Kashmir, Sikkim, Meghalaya, Manipur, Tripura, Chandigarh
- **Trauma Levels**: L1 (75), L2 (40), L3 (22)
- **Uniform bed structure**: Total + Available for ICU, CCU, General wards
- **Emergency contact**: 108 (India's national ambulance number) for every hospital
- **Rating field**: Google-style star ratings (3.5–4.8) displayed in cards and modals
- **Specialties & Services**: Full metadata per hospital

### Filtering & Patient Context
- **Patient Condition**: Trauma / Chest Pain / Stroke / Other
- **Trauma Level Filter**: L1 / L2 / L3
- **Specialty Filter**: All / Neurosurgery / Orthopedics / Emergency
- **ICU Availability Toggle** — Require hospitals with available ICU beds
- **Patient Age Input** — For triage context
- **First Aid Steps** — Contextual help overlay (draggable, positioned top-center over map)

### Actions & Emergency Integration
- **Call Ambulance (108)** — `tel:` links in result cards and detail modals
- **Get Directions** — Opens Google Maps with `origin=` (user location when available) and hospital name as destination
- **Hospital Detail Modal** — Beds, specialties, services, trauma level, rating, contact
- **View All on Map** — Toggle to show all 137 hospital markers
- **Refresh Availability** — Simulated real-time bed availability updates
- **Share Current Session** — Web Share API (fallback to clipboard) generating `?lat=&lng=&q=` URL
- **Emergency Dialing Sequence** — 30-second countdown → fake dialing window → SMS sent popup → emergency response (60s post-impact countdown)
- **Settings Modal** — Auto-closes immediately on crash simulation click

### CrashToCare Emergency Features
- **Impact Detection** — 3-second accelerometer threshold (4.2g+) triggers crash simulation
- **30-second post-impact countdown** — Visible timer in sensors overlay with MM:SS format
- **Centered crash alert overlay** — Full-screen modal with 60-second countdown
- **Fake emergency dialing window** — "Dialing 108..." UI with progress bar for 3 seconds
- **SMS sent popup** — "SMS sent to your emergency contact number." message after 3 seconds
- **Emergency response** — `initiateEmergencyResponse()` called after 8 seconds total
- **Settings auto-close** — Modal and dropdown close immediately on crash simulation click

### Favorites & Comparison
- **Star Icon Favorite** — Click ★/☆ in result cards to save hospitals (persisted in `localStorage` under `golden-hour-favorites`)
- **Compare Hospitals** — Side-by-side comparison panel for two hospitals
- **Patient Type Selector** — Road Accident / Bleeding / Cardiac / Trauma with first-aid steps overlay

## Quick Start

```bash
# Serve locally (Python 3)
python -m http.server 3000 --bind 127.0.0.1

# Or with Node
npx serve -l 3000

# Open http://localhost:3000
```

> **Cache busting**: Assets use `?v=3` query params. Hard-refresh (`Ctrl+F5` / `Cmd+Shift+R`) if changes aren't visible.

## Project Structure

```
crashtocare/
├── index.html          # Main HTML entry point
├── app.js              # Application logic (~52 KB, DOMContentLoaded handler)
├── style.css           # Styling with CSS variables, grid layout
├── data/
│   └── hospitals.json  # 137 hospital entries with full metadata
└── assets/             # (empty, reserved for future assets)
```

## Tech Stack

- **Mapping**: Leaflet 1.9.4 (unpkg CDN with SRI hashes)
- **Geocoding**: Nominatim OpenStreetMap (User-Agent: `CrashToCare/1.0`)
- **Directions**: Google Maps URLs (no API key required)
- **Storage**: `localStorage` for favorites (`crashtocare-favorites` array of hospital IDs)
- **No build step** — vanilla HTML/CSS/JS, runs on any static file server

## Data Source

All 137 hospitals are real, named facilities from verified public sources and government records. The dataset prioritizes West Bengal (68 entries) while maintaining coverage across 28 states/UTs. Every entry includes:
- Coordinates (lat/lng), city, state
- Trauma level (L1/L2/L3)
- Bed counts (total + available for ICU, CCU, General)
- Specialties array, services array
- Emergency contact (108)
- Rating (3.5–4.8)
- Emergency contact (108)

## Emergency Disclaimer

This tool assists in locating nearby trauma centers. In a real emergency, call **108** (India) or your local emergency number immediately. Do not rely solely on this application for life-critical decisions.

## Features in Detail

### Crash Simulation & Emergency Sequence
- **3-second impact detection** — Accelerometer threshold (4.2g+) triggers crash simulation
- **30-second post-impact countdown** — Visible timer in sensors overlay with MM:SS format
- **Centered crash alert overlay** — Full-screen modal with 60-second countdown
- **Fake emergency dialing window** — "Dialing 108..." UI with progress bar for 3 seconds
- **SMS sent popup** — "SMS sent to your emergency contact number." message after 3 seconds
- **Emergency response** — `initiateEmergencyResponse()` called after 8 seconds total
- **Settings auto-close** — Modal and dropdown close immediately on crash simulation click

### Sensor Simulation
- **Accelerometer monitoring** — Real-time 3g threshold detection
- **GPS speed monitoring** — Detects vehicle motion
- **Stationary detection** — Confirms no movement for 30 seconds post-impact
- **Visible 30-second countdown** — Below accelerometer in sensors overlay
- **Auto crash detection** — Toggle to enable/disable simulation

### SOS Relay (Offline — Bluetooth + WebRTC DataChannels)
- **SOS Relay** — `sendSOSRelay()` broadcasts emergency location to nearby peers via Bluetooth or WebRTC
- **Bluetooth Connection** — `connectBluetoothSOS()` uses Web Bluetooth API for direct device-to-device relay (no internet)
- **WebRTC Mesh** — `initWebRTCMesh()` creates Wi-Fi Direct style DataChannel connections (QR code pairing, no signaling server)
- **Relay Status** — Shows active peer count and connection type (Bluetooth/WebRTC)
- **Message Handling** — `handleIncomingMessage()` processes incoming SOS alerts and photo analyses
- **Auto-fallback** — Tries Bluetooth first, then WebRTC; relays across both

### Patient Profile Management
- **IndexedDB Storage** — Patient profiles and bystander photos persist across sessions
- **Bystander Photo Upload** — `analyzeScenePhoto()` processes user-submitted photos
- **Scene Analysis** — `renderSceneAnalysis()` displays damage indicators and health hazards
- **Profile Summary** — `getPatientProfileSummary()` shows key medical information

### Emergency Response
- **108 Emergency Call** — `callEmergencyNumber()` opens tel: links
- **SMS to Contacts** — `sendSMSToContacts()` sends message to emergency contacts stored in localStorage
- **Auto Emergency Response** — `initiateEmergencyResponse()` handles final response trigger

## Browser Compatibility

- Works in all modern browsers (Chrome, Firefox, Safari, Edge)
- Requires geolocation permission for current location feature
- Fallback directions use Google Maps (no API key needed)
- SMS functionality requires device support for tel: and SMS protocols

## License

MIT — Free to use, modify, and distribute.

## Emergency Disclaimer

This tool assists in locating nearby trauma centers. In a real emergency, call **108** (India) or your local emergency number immediately. Do not rely solely on this application for life-critical decisions.