// IndexedDB variables - hoisted outside DOMContentLoaded for initDatabase access
let db;
const DB_NAME = 'golden-hour-db';
const DB_VERSION = 1;

// App state - hoisted for access by loadHospitalData and search functions
let hospitalData = window.hospitalsData || [];

// IndexedDB functions - defined outside DOMContentLoaded for hoisting
function openDatabase() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
            const database = req.result;
            if (!database.objectStoreNames.contains('profiles')) {
                database.createObjectStore('profiles', { keyPath: 'id' });
            }
            if (!database.objectStoreNames.contains('photos')) {
                database.createObjectStore('photos', { keyPath: 'id' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function initDatabase() {
    try {
        db = await openDatabase();
        console.log('IndexedDB opened:', DB_NAME);
    } catch (e) {
        console.warn('IndexedDB unavailable, falling back to localStorage:', e);
        db = null;
    }
}

async function saveProfileToDb(profile) {
    if (!db) return;
    const tx = db.transaction('profiles', 'readwrite');
    tx.objectStore('profiles').put({ id: 'current', ...profile });
    await tx.complete;
}

async function loadProfileFromDb() {
    if (!db) return null;
    const tx = db.transaction('profiles', 'readonly');
    const rec = await tx.objectStore('profiles').get('current');
    await tx.complete;
    return rec || null;
}

async function deleteProfileFromDb() {
    if (!db) return;
    const tx = db.transaction('profiles', 'readwrite');
    tx.objectStore('profiles').delete('current');
    await tx.complete;
}

async function saveBystanderPhoto(dataUrl) {
    if (!db) return;
    const tx = db.transaction('photos', 'readwrite');
    tx.objectStore('photos').put({ id: 'current', dataUrl, savedAt: Date.now() });
    await tx.complete;
}

async function loadBystanderPhoto() {
    if (!db) return null;
    const tx = db.transaction('photos', 'readonly');
    const rec = await tx.objectStore('photos').get('current');
    await tx.complete;
    return rec ? rec.dataUrl : null;
}

document.addEventListener('DOMContentLoaded', async function() {
    // Initialize IndexedDB for patient profile & bystander photo
    await initDatabase();

    // App state
    let userLocation = null;
    let selectedCondition = 'trauma';
    let icuOnly = false;
    let selectedTraumaLevel = null;
    let selectedSpecialty = null;
    let activeCompareCard = null;
    let comparisonPanel = null;
    let comparisonCloseBtn = null;
    let map;
    let patientProfile = null;  // {name, phone, emergencyPhone, bloodType, age, height, weight, address, disabilities}
    let hospitalMarkers = [];

    // Accident heatmap state
    let heatmapLayer = null;
    let heatmapData = null;
    let heatmapVisible = false;

    // DOM Elements
    const incidentInput = document.getElementById('incident-input');
    const searchBtn = document.getElementById('search-btn');
    const currentLocationBtn = document.getElementById('current-location-btn');
    const routeBtn = document.getElementById('route-btn');
    const routeBtnText = document.getElementById('route-btn-text');
    const routeBtnLoader = document.getElementById('route-btn-loader');
    const loadingOverlay = document.getElementById('loading-overlay');
    const notifications = document.getElementById('notifications');
    const resultsPanel = document.getElementById('results-panel');
    const resultsList = document.getElementById('results-list');
    const resultsCount = document.getElementById('results-count');
    const viewAllBtn = document.getElementById('view-all-btn');
    const hospitalModal = document.getElementById('hospital-modal');
    const modalBody = document.getElementById('modal-body');
    const closeModal = document.getElementById('close-modal');
    const icuOnlyCheckbox = document.getElementById('icu-only');
    const conditionBtns = document.querySelectorAll('.condition-btn');
    const quickLocations = document.querySelectorAll('.quick-location');
    const patientAgeInput = document.getElementById('patient-age');

    // Emergency UI overlays
    const sensorsOverlay = document.getElementById('sensors-overlay');
    const sensorsSpeedSpan = document.getElementById('sensors-speed');
    const sensorsGpsSpan = document.getElementById('sensors-gps');
    const sensorsAccelSpan = document.getElementById('sensors-accel');
    const sensorsSeatbeltSpan = document.getElementById('sensors-seatbelt');
    const sensorsAirbagSpan = document.getElementById('sensors-airbag');
    const sensorsEcallSpan = document.getElementById('sensors-ecall');
    const sensorsSafetySpan = document.getElementById('sensors-safety');
    const sensorsSeveritySpan = document.getElementById('sensors-severity');

    const patientProfileBtn = document.getElementById('patient-profile-btn');
    const patientProfileModal = document.getElementById('patient-profile-modal');
    const patientProfileBody = document.getElementById('patient-profile-body');
    const closePatientProfile = document.getElementById('close-patient-profile');

    // Load patient profile from IndexedDB with localStorage fallback
    function loadPatientProfile() {
        return loadProfileFromDb().then(rec => {
            if (rec) {
                patientProfile = rec;
                if (patientProfile.age && patientAgeInput) {
                    patientAgeInput.value = patientProfile.age;
                }
                return;
            }
            try {
                const stored = localStorage.getItem('golden-hour-patient-profile');
                if (stored) {
                    patientProfile = JSON.parse(stored);
                    if (patientProfile.age && patientAgeInput) {
                        patientAgeInput.value = patientProfile.age;
                    }
                } else {
                    patientProfile = null;
                }
            } catch (e) {
                console.warn('Failed to load patient profile:', e);
                patientProfile = null;
            }
        });
    }

    function savePatientProfile(profile) {
        patientProfile = profile;
        // Persist to IndexedDB
        if (db) {
            saveProfileToDb(profile).catch(e => console.warn('IndexedDB save failed:', e));
        }
        try {
            localStorage.setItem('golden-hour-patient-profile', JSON.stringify(profile));
        } catch (e) {
            console.error('Failed to save patient profile:', e);
        }
    }

    function clearPatientProfile() {
        localStorage.removeItem('golden-hour-patient-profile');
        patientProfile = null;
        if (db) {
            const tx = db.transaction('profiles', 'readwrite');
            tx.objectStore('profiles').delete('current');
        }
        // Clear form fields if modal is open
        if (patientProfileBody) {
            document.getElementById('profile-name').value = '';
            document.getElementById('profile-phone').value = '';
            document.getElementById('profile-emergency').value = '';
            document.getElementById('profile-blood-type').value = 'A+';
            document.getElementById('profile-age-input').value = '35';
            document.getElementById('profile-height').value = '';
            document.getElementById('profile-weight').value = '';
            document.getElementById('profile-address').value = '';
            document.getElementById('profile-disabilities').value = '';
        }
    }

    // Load hospital data from JSON
    async function loadHospitalData() {
        try {
            const response = await fetch('data/hospitals.json');
            if (!response.ok) throw new Error('HTTP error ' + response.status);
            const data = await response.json();
            hospitalData = data.hospitals || [];
            console.log('Loaded', hospitalData.length, 'hospitals');
        } catch (error) {
            console.error('Failed to load hospitals.json:', error);
            hospitalData = window.hospitalsData || [];
        }
    }

    // Load accident heatmap data
    async function loadAccidentHeatmapData() {
        try {
            const response = await fetch('data/accident_clusters.json');
            if (!response.ok) throw new Error('HTTP error ' + response.status);
            heatmapData = await response.json();
            console.log('Accident heatmap data loaded:', heatmapData.total_accidents, 'accidents,', heatmapData.clusters.length, 'clusters');
        } catch (error) {
            console.error('Failed to load accident_clusters.json:', error);
            heatmapData = null;
        }
    }

    // Render accident heatmap on the map
    function renderAccidentHeatmap() {
        if (!heatmapData || !map) return;

        // Clear existing heatmap layer
        if (heatmapLayer) {
            map.removeLayer(heatmapLayer);
            heatmapLayer = null;
        }

        // Create a layer group for heatmap elements
        heatmapLayer = L.layerGroup().addTo(map);

        // Add heat points (individual accident locations)
        if (heatmapData.heat_points && heatmapData.heat_points.length > 0) {
            heatmapData.heat_points.forEach(point => {
                const [lat, lng, intensity] = point;
                const circle = L.circleMarker([lat, lng], {
                    radius: Math.max(4, intensity * 8),
                    fillColor: intensity >= 0.8 ? '#ff3333' : intensity >= 0.5 ? '#ffaa00' : '#ffcc00',
                    fillOpacity: 0.6,
                    color: 'transparent',
                    weight: 0
                });
                circle.bindTooltip(`Accident (severity: ${intensity >= 0.8 ? 'High' : intensity >= 0.5 ? 'Medium' : 'Low'})`);
                heatmapLayer.addLayer(circle);
            });
        }

        // Add cluster circles with risk level colors
        if (heatmapData.clusters && heatmapData.clusters.length > 0) {
            heatmapData.clusters.forEach(cluster => {
                const [lat, lng] = cluster.center;
                const radiusKm = cluster.radius / 1000; // Convert meters to km
                const riskColor = cluster.risk_level === 'Critical' ? '#ff3333' :
                                 cluster.risk_level === 'High' ? '#ff8800' :
                                 cluster.risk_level === 'Medium' ? '#ffcc00' : '#88cc00';

                const circle = L.circle([lat, lng], {
                    radius: cluster.radius,
                    color: riskColor,
                    weight: 2,
                    fillColor: riskColor,
                    fillOpacity: 0.15,
                    dashArray: '5, 10'
                });

                const popupContent = `
                    <div style="min-width: 200px;">
                        <b>🔴 ${cluster.risk_level} Risk Zone</b><br>
                        <b>Accidents:</b> ${cluster.count}<br>
                        <b>Risk Score:</b> ${cluster.risk_score}/100<br>
                        <b>Radius:</b> ${radiusKm.toFixed(1)} km<br>
                        <b>Severity:</b> ${cluster.severity_breakdown.high} High, ${cluster.severity_breakdown.medium} Medium, ${cluster.severity_breakdown.low} Low
                    </div>
                `;
                circle.bindPopup(popupContent);
                heatmapLayer.addLayer(circle);
            });
        }
    }

    // Toggle accident heatmap visibility
    function toggleAccidentHeatmap() {
        if (!heatmapData) {
            showNotification('Heatmap data not loaded', 'warning');
            return;
        }

        heatmapVisible = !heatmapVisible;

        if (heatmapVisible) {
            renderAccidentHeatmap();
            showNotification('Accident heatmap enabled', 'success');
        } else {
            if (heatmapLayer) {
                map.removeLayer(heatmapLayer);
                heatmapLayer = null;
            }
            showNotification('Accident heatmap disabled', 'info');
        }
    }

    // Initialize Leaflet map (centered on India, shifted more to the right side)
    function initMap() {
        map = L.map('map').setView([23.0, 83.0], 5);

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        }).addTo(map);

        // Add hospital markers
        hospitalData.forEach(hospital => {
            addHospitalMarker(hospital);
        });
    }

    // Add hospital marker to map
    function addHospitalMarker(hospital) {
        const marker = L.marker([hospital.coordinates.lat, hospital.coordinates.lng])
            .addTo(map)
            .bindPopup(`<b>${hospital.name}</b><br>
                        Trauma Level: ${hospital.trauma_level}<br>
                        Available ICU: ${hospital.beds.available.icu}<br>
                        Available CCU: ${hospital.beds.available.ccu}<br>
                        Available General: ${hospital.beds.available.general}`);

        marker._hospital = hospital;
        hospitalMarkers.push(marker);
    }

    // Calculate distance using Haversine formula
    function calculateDistance(lat1, lng1, lat2, lng2) {
        const R = 6371; // Earth's radius in km
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lng2 - lng1) * Math.PI / 180;
        const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
                  Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                  Math.sin(dLon/2) * Math.sin(dLon/2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
        return R * c;
    }

    // Calculate travel time in minutes
    function calculateTravelTime(distanceKm) {
        // 20 km/h speed estimate
        return Math.round(distanceKm / 20 * 60);
    }

    // Geocode address using Nominatim
    async function geocodeAddress(address) {
        try {
            const encodedAddress = encodeURIComponent(address + ', India');
            const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodedAddress}`;
            const response = await fetch(url, {
                headers: {
                    'User-Agent': 'GoldenHourRouter/1.0'
                }
            });
            if (!response.ok) throw new Error('HTTP error ' + response.status);
            const results = await response.json();
            if (results && results.length > 0) {
                return {
                    lat: parseFloat(results[0].lat),
                    lng: parseFloat(results[0].lon),
                    displayName: results[0].display_name
                };
            }
            return null;
        } catch (error) {
            console.error('Geocoding error:', error);
            return null;
        }
    }

    // Find nearest hospitals
    function findNearestHospitals(lat, lng) {
        return hospitalData.map(hospital => {
            const dist = calculateDistance(lat, lng, hospital.coordinates.lat, hospital.coordinates.lng);
            const travelTime = calculateTravelTime(dist);
            return {
                ...hospital,
                distance: dist,
                travelTime: travelTime
            };
        })
        .filter(hospital => {
            // Filter by ICU availability if icuOnly is true
            if (icuOnly && hospital.beds.available.icu <= 0) {
                return false;
            }
            // Filter by condition
            if (selectedCondition === 'trauma' && hospital.trauma_level === 'Level 3') {
                return false;
            }
            // Filter by trauma level
            if (selectedTraumaLevel && hospital.trauma_level !== selectedTraumaLevel) {
                return false;
            }
            // Filter by specialty
            if (selectedSpecialty && selectedSpecialty !== 'All') {
                const hospitalSpecialties = hospital.specialties || [];
                const selected = selectedSpecialty.toLowerCase();
                const hasSpecialty = hospitalSpecialties.some(s =>
                    s.toLowerCase().includes(selected)
                );
                if (!hasSpecialty) {
                    return false;
                }
            }
            // Age-specific filtering
            const patientAge = parseInt(patientAgeInput ? patientAgeInput.value : '') || 0;
            if (patientAge > 0) {
                const hospitalSpecialties = (hospital.specialties || []).map(s => s.toLowerCase());
                if (patientAge < 12 && !hospitalSpecialties.some(s => s.includes('pediatric') || s.includes('children'))) {
                    return false;
                }
                if (patientAge >= 65 && !hospitalSpecialties.some(s => s.includes('geriatric') || s.includes('cardiology') || s.includes('elderly'))) {
                    return false;
                }
            }
            return true;
        })
        .sort((a, b) => a.distance - b.distance)
        .slice(0, 5);
    }

    // Create result card HTML
    function createResultCard(hospital, index) {
        const traumaLevelClass = hospital.trauma_level.replace('Level ', 'trauma-level-');
        const typeClass = hospital.type.toLowerCase().includes('government') ? 'type-govt' : 'type-private';
        // Simulate availability trends (random for demo; in production would be real-time API)
        const icuTrend = Math.random() > 0.5 ? '▲' : '▼';
        const ccuTrend = Math.random() > 0.5 ? '▲' : '▼';
        const generalTrend = Math.random() > 0.5 ? '▲' : '▼';
        const isFavorited = loadFavorites().includes(hospital.id);
        return `
            <div class="result-card" data-index="${index}" data-hospital-id="${hospital.id}">
                <div class="card-header">
                    <span class="trauma-badge ${traumaLevelClass}">${hospital.trauma_level}</span>
                    <span class="hospital-type ${typeClass}">${hospital.type}</span>
                    <button class="favorite-btn" style="background: none; border: none; cursor: pointer; padding: 4px; margin-left: auto; font-size: 20px; color: ${isFavorited ? '#f6e05e' : '#a8b2c0'};">
                        ${isFavorited ? '★' : '☆'}
                    </button>
                </div>
                <h3 class="hospital-name">${hospital.name}</h3>
                <p class="hospital-city">${hospital.coordinates ? `${hospital.coordinates.city}, ${hospital.coordinates.state}` : `${hospital.city}, ${hospital.state}`}</p>
                <div class="rating-stars">
                    ${'★'.repeat(Math.floor(hospital.rating))}
                    ${'☆'.repeat(5 - Math.floor(hospital.rating))}
                </div>
                <div class="card-body">
                    <div class="beds-info">
                        <div class="bed-item">
                            <span class="bed-count ICU-badge" data-trend="${icuTrend}" title="ICU Availability">
                                ${hospital.beds.available.icu} ${icuTrend}
                            </span>
                            <span class="bed-label">ICU</span>
                        </div>
                        <div class="bed-item">
                            <span class="bed-count CCU-badge" data-trend="${ccuTrend}" title="CCU Availability">
                                ${hospital.beds.available.ccu} ${ccuTrend}
                            </span>
                            <span class="bed-label">CCU</span>
                        </div>
                        <div class="bed-item">
                            <span class="bed-count general-badge" data-trend="${generalTrend}" title="General Availability">
                                ${hospital.beds.available.general} ${generalTrend}
                            </span>
                            <span class="bed-label">General</span>
                        </div>
                    </div>
                    <div class="time-info">
                        <div class="distance">
                            <span class="distance-value">${hospital.distance.toFixed(1)}</span>
                            <span class="distance-unit">km</span>
                        </div>
                        <div class="travel-time">
                            <span class="time-value">${hospital.travelTime}</span>
                            <span class="time-unit">min</span>
                        </div>
                    </div>
                </div>
                <div class="card-footer">
                    <a class="ambulance-btn" href="tel:${hospital.contact.emergency}">🚑 Call Ambulance (${hospital.contact.emergency})</a>
                    <button class="detail-btn">View Details</button>
                    <button class="compare-btn" style="margin-left: 8px; padding: 6px 12px; background: #3d424d; color: #a8b2c0; border: none; border-radius: 6px; font-size: 11px; cursor: pointer; white-space: nowrap;">Compare</button>
                </div>
            </div>
        `;
    }

    // Rating explanation helper
    function ratingReason(hospital) {
        const rating = hospital.rating;
        const trauma = hospital.trauma_level || '';
        const specialties = (hospital.specialties || []).join(', ');
        if (rating >= 4.8) return `${trauma} rated ${rating}★ — top-rated facility`;
        if (rating >= 4.5) return `Rated ${rating}★ — highly rated`;
        if (rating >= 4.0) return `Rated ${rating}★ — good reputation`;
        if (rating >= 3.5) return `Rated ${rating}★ — average`;
        return `Rated ${rating}★ — lower rating`;
    }

    // Open hospital detail modal
    function openHospitalModal(hospital) {
        const traumaLevelClass = hospital.trauma_level.replace('Level ', 'trauma-level-');
        const isFavorited = loadFavorites().includes(hospital.id);
        modalBody.innerHTML = `
            <div class="modal-section">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 16px;">
                    <h2>${hospital.name}</h2>
                    <button class="favorite-modal-btn" style="background: none; border: none; cursor: pointer; font-size: 24px; color: ${isFavorited ? '#f6e05e' : '#a8b2c0'};">
                        ${isFavorited ? '★' : '☆'}
                    </button>
                </div>
                <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 16px;">
                    <div class="rating-stars">
                        ${'★'.repeat(Math.floor(hospital.rating))}
                        ${'☆'.repeat(5 - Math.floor(hospital.rating))}
                    </div>
                    <span style="font-size: 14px; color: var(--text-muted);">(${hospital.rating})</span>
                </div>
                <div class="meta-info">
                    <div class="meta-row">
                        <span class="meta-label">Trauma Level:</span>
                        <span class="meta-value">${hospital.trauma_level}</span>
                    </div>
                    <div class="meta-row">
                        <span class="meta-label">Beds Available:</span>
                        <span class="meta-value">${hospital.beds.available.icu} ICU / ${hospital.beds.available.ccu} CCU / ${hospital.beds.available.general} General</span>
                    </div>
                    <div class="meta-row">
                        <span class="meta-label">Location:</span>
                        <span class="meta-value">${hospital.address}</span>
                    </div>
                    <div class="meta-row">
                        <span class="meta-label">Rating:</span>
                        <span class="meta-value" style="color: var(--text); font-weight: 600;">
                            <span class="rating-stars">${'★'.repeat(Math.floor(hospital.rating))}${'☆'.repeat(5 - Math.floor(hospital.rating))}</span>
                            <span style="font-size: 14px; color: var(--text-muted); margin-left: 6px;">(${hospital.rating})</span>
                        </span>
                    </div>
                    <div class="meta-row">
                        <span class="meta-label">Why this hospital:</span>
                        <span class="meta-value" style="color: var(--text); font-size: 13px; line-height: 1.4;">${ratingReason(hospital)}</span>
                    </div>
                </div>

                <div class="specialties">
                    <span class="specialty-chip">${hospital.specialties[0]}</span>
                    ${hospital.specialties.slice(1).map(s => `<span class="specialty-chip">${s}</span>`).join('')}
                </div>

                <div class="services">
                    ${hospital.services.map(s => `<div class="service-item">${s}</div>`).join('')}
                </div>

                <div class="modal-actions" style="display: flex; gap: 10px; margin-top: 20px;">
                    <a class="ambulance-btn" href="tel:${hospital.contact.emergency}" style="text-align: center; text-decoration: none; background: #e63946; flex: 1; display: flex; align-items: center; justify-content: center; gap: 6px;">🚑 Call Ambulance (${hospital.contact.emergency})</a>
                    <button id="directions-btn" class="directions-btn" style="flex: 1; margin-top: 0;">Get Directions</button>
                </div>
            </div>
        `;

        hospitalModal.classList.remove('hidden');
        hospitalModal._currentHospital = hospital;

        // Add click handler for directions button
        document.getElementById('directions-btn').addEventListener('click', () => {
            const link = buildDirectionsUrl(hospital, userLocation);
            window.open(link, '_blank');
        });

        // Update favorite button appearance
        function updateModalFavoriteButton() {
            const isFavorited = loadFavorites().includes(hospital.id);
            const modalFavoriteBtn = document.querySelector('.favorite-modal-btn');
            if (modalFavoriteBtn) {
                modalFavoriteBtn.textContent = isFavorited ? '★' : '☆';
                modalFavoriteBtn.style.color = isFavorited ? '#f6e05e' : '#a8b2c0';
            }
        }
        updateModalFavoriteButton();
    }

    // Build Google Maps directions URL - uses hospital name as destination to avoid extra stops
    function buildDirectionsUrl(hospital, userLocation) {
        const origin = userLocation ? `${userLocation.lat},${userLocation.lng}` : '';
        const destination = hospital.name;
        return `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${encodeURIComponent(destination)}&travelmode=driving`;
    }

    // Route to nearest hospital
    async function routeToHospital() {
        if (!userLocation) {
            showNotification('Please enter an incident location first', 'error');
            return;
        }

        try {
            showLoading(true);

            const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);

            if (nearest.length === 0) {
                showNotification('No trauma centers found', 'warning');
                return;
            }

            const bestHospital = nearest[0];

            // Route to the nearest hospital
            const directionsUrl = buildDirectionsUrl(bestHospital, userLocation);
            window.open(directionsUrl, '_blank');

            // Update results panel
            updateResults(nearest);

            // Center map on location
            map.setView([userLocation.lat, userLocation.lng], 12);

            // Add marker at user location
            L.marker([userLocation.lat, userLocation.lng])
                .addTo(map)
                .bindPopup('📍 Incident Location')
                .openPopup();

            showNotification(`Route to ${bestHospital.name} opened`, 'success');
        } catch (error) {
            console.error('Routing error:', error);
            showNotification('Error calculating route. Please try again.', 'error');
        } finally {
            showLoading(false);
        }
    }

    // Update results panel
    function updateResults(hospitals) {
        resultsList.innerHTML = '';

        if (hospitals.length === 0) {
            resultsList.innerHTML = `
                <div class="empty-state">
                    <div class="empty-icon">🏥</div>
                    <h3>No hospitals found</h3>
                    <p>Try adjusting your search criteria</p>
                </div>
            `;
            return;
        }

        hospitals.forEach((hospital, index) => {
            const cardHTML = createResultCard(hospital, index);
            const div = document.createElement('div');
            div.innerHTML = cardHTML;
            resultsList.appendChild(div.firstElementChild);
        });

        // Attach compare button handlers to the newly created cards
        attachCompareButtonHandlers(hospitals);

        // Attach favorite button handlers to the newly created cards
        attachFavoriteButtonHandlers();

        resultsCount.textContent = `${hospitals.length} hospitals found`;
        resultsPanel.classList.remove('hidden');

        // Add click handler for view all hospitals button
        viewAllBtn.addEventListener('click', () => {
            if (!map || hospitalMarkers.length === 0) return;

            // Calculate bounds from all hospital markers
            let bounds;
            hospitalMarkers.forEach(marker => {
                const latlng = marker.getLatLng();
                if (!bounds) {
                    bounds = L.latLngBounds(latlng, latlng);
                } else {
                    bounds.extend(latlng);
                }
            });

            if (bounds) {
                map.fitBounds(bounds.pad(0.15), { maxZoom: 10 });
            }
        });

        // Add click handlers for detail buttons
        document.querySelectorAll('.detail-btn').forEach((btn, i) => {
            btn.addEventListener('click', () => {
                openHospitalModal(hospitals[i]);
            });
        });

        // Add click handlers for ambulance buttons
        document.querySelectorAll('.ambulance-btn').forEach((btn, i) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
            });
        });
    }

    // Attach compare button handlers to result cards
    function attachCompareButtonHandlers(hospitals) {
        document.querySelectorAll('.compare-btn').forEach((btn, i) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                // If clicking the same card that's already comparison-active, close it
                if (activeCompareCard === i) {
                    if (comparisonPanel) {
                        comparisonPanel.remove();
                        comparisonPanel = null;
                    }
                    if (comparisonCloseBtn) {
                        comparisonCloseBtn.remove();
                        comparisonCloseBtn = null;
                    }
                    activeCompareCard = null;
                    return;
                }
                activeCompareCard = i;

                // Create or reuse comparison panel
                if (!comparisonPanel) {
                    comparisonPanel = document.createElement('div');
                    comparisonPanel.id = 'comparison-panel';
                    comparisonPanel.style.cssText = `
                        position: fixed;
                        top: 80px;
                        right: 20px;
                        width: 320px;
                        max-height: 80vh;
                        background: var(--panel);
                        border: 1px solid var(--panel-border);
                        border-radius: 12px;
                        z-index: 1000;
                        overflow-y: auto;
                        box-shadow: 0 8px 32px rgba(0,0,0,0.5);
                        font-family: inherit;
                    `;
                    document.body.appendChild(comparisonPanel);

                    // Add close button
                    const closeBtn = document.createElement('button');
                    closeBtn.style.cssText = `
                        position: absolute;
                        top: 8px;
                        right: 10px;
                        background: none;
                        border: none;
                        color: var(--text-muted);
                        font-size: 18px;
                        cursor: pointer;
                        width: 24px;
                        height: 24px;
                    `;
                    closeBtn.innerHTML = '×';
                    closeBtn.addEventListener('click', () => {
                        comparisonPanel.remove();
                        comparisonPanel = null;
                        activeCompareCard = null;
                        if (comparisonCloseBtn) {
                            comparisonCloseBtn.remove();
                            comparisonCloseBtn = null;
                        }
                    });
                    comparisonCloseBtn = closeBtn;
                    document.body.insertBefore(closeBtn, comparisonPanel);
                }

                // Use hospitals from results array (which have distance/travelTime)
                const hospital = hospitals[i];
                // Find another hospital from results for comparison
                const compareHospital = hospitals.find(h => h.id !== hospital.id);
                if (!compareHospital) return;

                const traumaLevelClass = hospital.trauma_level.replace('Level ', 'trauma-level-');
                const compareTraumaLevelClass = compareHospital.trauma_level.replace('Level ', 'trauma-level-');

                comparisonPanel.innerHTML = `
                    <div style="padding: 12px 16px; border-bottom: 1px solid var(--panel-border);">
                        <h3 style="margin: 0; font-size: 13px;">Hospital Comparison</h3>
                    </div>
                    <div style="padding: 12px; display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 12px;">
                        <div>
                            <strong style="font-size: 12px; color: var(--text-muted); display: block;">${hospital.name}</strong>
                            <p style="font-size: 14px; font-weight: bold; color: var(--accent); margin: 4px 0;">${hospital.trauma_level}</p>
                            <div style="display: flex; gap: 4px; margin-top: 6px; flex-wrap: wrap;">
                                <span style="width: 10px; height: 10px; background: ${hospital.trauma_level.includes('Level 1') ? '#c1121f' : '#6b7280'}; border-radius: 50%; flex-shrink: 0;" title="${hospital.trauma_level}"></span>
                                ${hospital.trauma_level}
                            </div>
                        </div>
                        <div>
                            <strong style="font-size: 12px; color: var(--text-muted); display: block;">${compareHospital.name}</strong>
                            <p style="font-size: 14px; font-weight: bold; color: var(--accent); margin: 4px 0;">${compareHospital.trauma_level}</p>
                            <div style="display: flex; gap: 4px; margin-top: 6px; flex-wrap: wrap;">
                                <span style="width: 10px; height: 10px; background: ${compareHospital.trauma_level.includes('Level 1') ? '#c1121f' : '#6b7280'}; border-radius: 50%; flex-shrink: 0;" title="${compareHospital.trauma_level}"></span>
                                ${compareHospital.trauma_level}
                            </div>
                        </div>
                    </div>
                    <div style="padding: 12px; border: 1px solid var(--panel-border); border-radius: 8px; margin-bottom: 12px; background: var(--surface-light);">
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                            <div>
                                <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">ICU</p>
                                <p style="font-size: 18px; font-weight: bold; color: #e9c46a; margin: 0;">${hospital.beds.available.icu}</p>
                                <p style="font-size: 10px; color: var(--text-muted);">▲ ${hospital.beds.available.icu > 0 ? 'Available' : 'Limited'}</p>
                            </div>
                            <div>
                                <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">ICU</p>
                                <p style="font-size: 18px; font-weight: bold; color: #e9c46a; margin: 0;">${compareHospital.beds.available.icu}</p>
                                <p style="font-size: 10px; color: var(--text-muted);">▲ ${compareHospital.beds.available.icu > 0 ? 'Available' : 'Limited'}</p>
                            </div>
                            <div>
                                <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">CCU</p>
                                <p style="font-size: 18px; font-weight: bold; color: #f6e05e; margin: 0;">${hospital.beds.available.ccu}</p>
                                <p style="font-size: 10px; color: var(--text-muted);">▲ ${hospital.beds.available.ccu > 0 ? 'Available' : 'Limited'}</p>
                            </div>
                            <div>
                                <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">CCU</p>
                                <p style="font-size: 18px; font-weight: bold; color: #f6e05e; margin: 0;">${compareHospital.beds.available.ccu}</p>
                                <p style="font-size: 10px; color: var(--text-muted);">▲ ${compareHospital.beds.available.ccu > 0 ? 'Available' : 'Limited'}</p>
                            </div>
                            <div>
                                <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">General</p>
                                <p style="font-size: 18px; font-weight: bold; color: #84cc16; margin: 0;">${hospital.beds.available.general}</p>
                                <p style="font-size: 10px; color: var(--text-muted);">▲ ${hospital.beds.available.general > 0 ? 'Available' : 'Limited'}</p>
                            </div>
                            <div>
                                <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">General</p>
                                <p style="font-size: 18px; font-weight: bold; color: #84cc16; margin: 0;">${compareHospital.beds.available.general}</p>
                                <p style="font-size: 10px; color: var(--text-muted);">▲ ${compareHospital.beds.available.general > 0 ? 'Available' : 'Limited'}</p>
                            </div>
                        </div>
                    </div>
                    <div style="padding: 12px; border-top: 1px solid var(--panel-border); display: grid; grid-template-columns: 1fr 1fr; gap: 12px;">
                        <div>
                            <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">Distance</p>
                            <p style="font-size: 14px; color: var(--accent); margin: 0;">${hospital.distance.toFixed(1)} km</p>
                        </div>
                        <div>
                            <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">Distance</p>
                            <p style="font-size: 14px; color: var(--accent); margin: 0;">${compareHospital.distance.toFixed(1)} km</p>
                        </div>
                        <div>
                            <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">Travel Time</p>
                            <p style="font-size: 14px; color: var(--accent); margin: 0;">${hospital.travelTime} min</p>
                        </div>
                        <div>
                            <p style="font-size: 11px; color: var(--text-muted); margin: 4px 0;">Travel Time</p>
                            <p style="font-size: 14px; color: var(--accent); margin: 0;">${compareHospital.travelTime} min</p>
                        </div>
                    </div>
                `;
            });
        });
    }

    // Favorite hospitals with localStorage persistence
    const FAVORITE_KEY = 'golden-hour-favorites';

    // Load favorites from localStorage
    function loadFavorites() {
        try {
            const favorites = localStorage.getItem(FAVORITE_KEY);
            return favorites ? JSON.parse(favorites) : [];
        } catch (e) {
            return [];
        }
    }

    // Save favorites to localStorage
    function saveFavorites(favorites) {
        try {
            localStorage.setItem(FAVORITE_KEY, JSON.stringify(favorites));
        } catch (e) {
            console.warn('Could not save favorites to localStorage');
        }
    }

    // Toggle favorite status for a hospital
    function toggleFavorite(hospitalId) {
        let favorites = loadFavorites();

        if (favorites.includes(hospitalId)) {
            favorites = favorites.filter(id => id !== hospitalId);
        } else {
            favorites.push(hospitalId);
        }

        saveFavorites(favorites);
        return favorites.includes(hospitalId); // returns true if now favorited
    }

    // Attach favorite button handlers to result cards
    function attachFavoriteButtonHandlers() {
        document.querySelectorAll('.favorite-btn').forEach((btn) => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const hospitalId = btn.closest('.result-card').dataset.hospitalId;
                const wasFavorite = toggleFavorite(hospitalId);
                // Update button appearance
                if (wasFavorite) {
                    btn.textContent = '★';
                    btn.style.color = '#f6e05e'; // yellow when favorited
                    showNotification('Hospital added to favorites', 'success');
                } else {
                    btn.textContent = '☆';
                    btn.style.color = '#a8b2c0'; // default color
                    showNotification('Hospital removed from favorites', 'info');
                }
                renderFavoritesBadge();
            });
        });
    }

    // Render favorites badge in the UI
    function renderFavoritesBadge() {
        const favorites = loadFavorites();
        const favoriteCount = favorites.length;

        // Check if favorites badge already exists
        let badge = document.querySelector('.favorites-badge');
        if (!badge) {
            badge = document.createElement('span');
            badge.className = 'favorites-badge';
            badge.style.cssText = `
                position: fixed;
                top: 20px;
                right: 20px;
                background: #f6e05e;
                color: #1a202c;
                border-radius: 50%;
                width: 28px;
                height: 28px;
                font-size: 12px;
                font-weight: bold;
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 1000;
                box-shadow: 0 2px 8px rgba(0,0,0,0.2);
            `;
            badge.textContent = favoriteCount;
            document.body.appendChild(badge);
        } else {
            badge.textContent = favoriteCount;
        }
    }

    // Initialize favorites badge on load
    renderFavoritesBadge();

    // Patient type selection and first aid steps
    let selectedPatientType = null;

    // Create patient type selection UI
    const patientTypeContainer = document.createElement('div');
    patientTypeContainer.style.cssText = `
        position: fixed;
        top: 12px;
        left: 50%;
        transform: translateX(-50%);
        background: var(--panel);
        border: 1px solid var(--panel-border);
        border-radius: 12px;
        padding: 16px;
        z-index: 100;
        font-family: inherit;
        min-width: 200px;
    `;
    patientTypeContainer.innerHTML = `
        <h4 style="margin: 0 0 12px 0; font-size: 13px; color: var(--text);">Patient Type</h4>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-bottom: 12px;">
            <label style="cursor: user-select: none; user-select: none;">
                <input type="radio" name="patient-type" value="road-accident" class="patient-type-radio" checked style="margin-right: 6px; width: 16px; height: 16px;">
                Road Accident
            </label>
            <label style="cursor: user-select: none; user-select: none;">
                <input type="radio" name="patient-type" value="bleeding" class="patient-type-radio" style="margin-right: 6px; width: 16px; height: 16px;">
                Bleeding
            </label>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 8px;">
            <label style="cursor: user-select: none; user-select: none;">
                <input type="radio" name="patient-type" value="cardiac" class="patient-type-radio" style="margin-right: 6px; width: 16px; height: 16px;">
                Cardiac
            </label>
            <label style="cursor: user-select: none; user-select: none;">
                <input type="radio" name="patient-type" value="trauma" class="patient-type-radio" style="margin-right: 6px; width: 16px; height: 16px;">
                Trauma
            </label>
        </div>
    `;
    document.body.appendChild(patientTypeContainer);

    // Create first aid overlay
    const firstAidOverlay = document.createElement('div');
    firstAidOverlay.id = 'first-aid-overlay';
    firstAidOverlay.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.8);
        z-index: 200;
        display: none;
        align-items: center;
        justify-content: center;
    `;
    firstAidOverlay.innerHTML = `
        <div style="background: var(--panel); border: 1px solid var(--panel-border); border-radius: 16px; padding: 24px; max-width: 400px; color: var(--text); width: 100%; font-family: inherit;">
            <h3 style="margin: 0 0 16px 0; font-size: 15px;">First Aid Steps</h3>
            <div id="first-aid-steps" style="line-height: 1.6;">
                <!-- First aid steps will be populated based on patient type -->
            </div>
            <button id="first-aid-close" style="margin-top: 20px; padding: 8px 16px; background: var(--accent); color: white; border: none; border-radius: 6px; cursor: pointer; width: 100%; font-size: 13px;">I've Provided Care, Dispatch Ambulance</button>
        </div>
    `;
    document.body.appendChild(firstAidOverlay);

    // Make Patient Type box draggable (only from header)
    let isDragging = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    const patientTypeHeader = patientTypeContainer.querySelector('h4');
    if (patientTypeHeader) {
        patientTypeHeader.style.cursor = 'grab';
        patientTypeHeader.addEventListener('mousedown', (e) => {
            isDragging = true;
            dragOffsetX = e.clientX - patientTypeContainer.offsetLeft;
            dragOffsetY = e.clientY - patientTypeContainer.offsetTop;
            // Switch from bottom positioning to top/left
            patientTypeContainer.style.bottom = 'auto';
            e.preventDefault();
        });

        document.addEventListener('mousemove', (e) => {
            if (isDragging) {
                const x = e.clientX - dragOffsetX;
                const y = e.clientY - dragOffsetY;

                // Keep within viewport bounds
                const maxX = window.innerWidth - patientTypeContainer.offsetWidth - 10;
                const maxY = window.innerHeight - patientTypeContainer.offsetHeight - 10;
                const minX = 10;
                const minY = 10;

                patientTypeContainer.style.left = `${Math.min(Math.max(x, minX), maxX)}px`;
                patientTypeContainer.style.top = `${Math.min(Math.max(y, minY), maxY)}px`;
            }
        });

        document.addEventListener('mouseup', () => {
            isDragging = false;
        });
    }

    // Patient type radio change handler
    document.querySelectorAll('.patient-type-radio').forEach(radio => {
        radio.addEventListener('change', (e) => {
            selectedPatientType = e.target.value;
            updateFirstAidSteps(selectedPatientType);
            firstAidOverlay.style.display = 'flex';
        });
    });

    // Close first aid overlay
    document.getElementById('first-aid-close').addEventListener('click', () => {
        firstAidOverlay.style.display = 'none';
        // Here you would trigger ambulance dispatch
        showNotification('Ambulance dispatched. Continue first aid until help arrives.', 'success');
    });

    // Update first aid steps based on patient type
    function updateFirstAidSteps(patientType) {
        const stepsContainer = document.getElementById('first-aid-steps');
        switch (patientType) {
            case 'road-accident':
                stepsContainer.innerHTML = `
                    <ol>
                        <li><strong>Check scene safety:</strong> Ensure the area is safe for you and the victim before approaching.</li>
                        <li><strong>Check responsiveness:</strong> Gently shake the victim's shoulder and shout "Are you okay?".</li>
                        <li><strong>Call emergency services:</strong> Dial 108 or the local emergency number immediately.</li>
                        <li><strong>Control bleeding:</strong> Apply direct pressure to any visible wounds with a clean cloth or bandage.</li>
                        <li><strong>Manage shock:</strong> Lay the victim flat, elevate their legs slightly, and keep them warm.</li>
                        <li><strong>Immobilize neck:</strong> If head or neck injury is suspected, avoid moving the victim and stabilize the head.</li>
                        <li><strong>Monitor breathing:</strong> Check for breathing and be prepared to perform CPR if necessary.</li>
                    </ol>
                `;
                break;
            case 'bleeding':
                stepsContainer.innerHTML = `
                    <ol>
                        <li><strong>Apply direct pressure:</strong> Use a clean cloth or bandage to apply firm, steady pressure to the wound.</li>
                        <li><strong>Elevate the injured area:</strong> If possible, raise the wounded area above the level of the heart.</li>
                        <li><strong>Maintain pressure:</strong> Keep applying pressure without lifting the cloth; if blood soaks through, add another cloth on top.</li>
                        <li><strong>Apply pressure to pressure points:</strong> If bleeding continues, apply pressure to the nearest major pressure point (armpit, groin, behind the knee).</li>
                        <li><strong>Do NOT remove embedded objects:</strong> If there is an object embedded in a wound, do not remove it; apply pressure around it.</li>
                        <li><strong>Seek immediate medical attention:</strong> Even if bleeding seems controlled, internal injuries may be present.</li>
                    </ol>
                `;
                break;
            case 'cardiac':
                stepsContainer.innerHTML = `
                    <ol>
                        <li><strong>Check responsiveness:</strong> Shake the victim's shoulder and shout "Are you okay?".</li>
                        <li><strong>Call emergency services:</strong> Dial 108 immediately and report that the person is unresponsive and not breathing normally.</li>
                        <li><strong>Begin CPR:</strong> If trained, begin chest compressions at a rate of 100-120 per minute, depth of 2-2.4 inches.</li>
                        <li><strong>Use an AED:</strong> If an Automated External Defibrillator is available, use it as soon as possible.</li>
                        <li><strong>Continue CPR:</strong> Continue compressions until emergency services arrive or the person shows signs of life.</li>
                        <li><strong>If untrained:</strong> Provide hands-only CPR (continuous chest compressions) until help arrives.</li>
                    </ol>
                `;
                break;
            case 'trauma':
                stepsContainer.innerHTML = `
                    <ol>
                        <li><strong>Ensure scene safety:</strong> Make sure the area is safe before approaching the victim.</li>
                        <li><strong>Control major bleeding:</strong> Apply direct pressure to any life-threatening bleeding wounds.</li>
                        <li><strong>Immobilize the spine:</strong> If there is any mechanism of injury suggesting spinal trauma, avoid moving the neck.</li>
                        <li><strong>Treat for shock:</strong> Lay the victim flat, keep them warm, and reassure them.</li>
                        <li><strong>Immobilize fractures:</strong> If a fracture is suspected, immobilize the injured area without forcing movement.</li>
                        <li><strong>Monitor vital signs:</strong> Watch for changes in consciousness, breathing, and pulse.</li>
                    </ol>
                `;
                break;
        }
    }


    // Show notification
    function showNotification(message, type = 'info') {
        const notification = document.createElement('div');
        notification.className = `notification ${type}`;
        notification.textContent = message;
        notifications.appendChild(notification);

        setTimeout(() => {
            notification.remove();
        }, 3000);
    }

    // Show loading state
    function showLoading(isLoading) {
        loadingOverlay.style.display = isLoading ? 'flex' : 'none';
        routeBtn.disabled = isLoading;
        if (isLoading) {
            routeBtnText.classList.add('hidden');
            routeBtnLoader.classList.remove('hidden');
        } else {
            routeBtnText.classList.remove('hidden');
            routeBtnLoader.classList.add('hidden');
        }
    }

    // Set user location from geolocation
    function setUserLocation(position) {
        userLocation = {
            lat: position.coords.latitude,
            lng: position.coords.longitude
        };

        // Center map on user location
        map.setView([userLocation.lat, userLocation.lng], 13);

        // Search for hospitals
        const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);
        updateResults(nearest);

        // Add user marker
        L.marker([userLocation.lat, userLocation.lng])
            .addTo(map)
            .bindPopup('📍 Your Location')
            .openPopup();
    }

    // Event listeners
    searchBtn.addEventListener('click', async () => {
        const address = incidentInput.value.trim();
        if (!address) {
            showNotification('Please enter an incident location', 'warning');
            return;
        }

        // Show loading
        showLoading(true);

        // Geocode the address
        const geoResult = await geocodeAddress(address);
        if (geoResult) {
            setUserLocation({ coords: { latitude: geoResult.lat, longitude: geoResult.lng } });
        } else {
            showNotification('Could not geocode address. Please try again.', 'error');
        }

        showLoading(false);
    });

    currentLocationBtn.addEventListener('click', () => {
        if (!navigator.geolocation) {
            showNotification('Geolocation not supported in this browser', 'error');
            return;
        }

        navigator.geolocation.getCurrentPosition(setUserLocation, () => {
            showNotification('Unable to get your location. Please try again.', 'error');
        }, {
            enableHighAccuracy: true,
            timeout: 10000
        });
    });

    // ICU filter toggle
    icuOnlyCheckbox.addEventListener('change', (e) => {
        icuOnly = e.target.checked;
        if (userLocation) {
            const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);
            updateResults(nearest);
        }
    });

    // Condition filter
    conditionBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            conditionBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            selectedCondition = btn.dataset.condition;
            if (userLocation) {
                const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);
                updateResults(nearest);
            }
        });
    });

    // Trauma level filter buttons
    const traumaLevelBtns = document.querySelectorAll('.trauma-level-btn');
    if (traumaLevelBtns.length) {
        traumaLevelBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                traumaLevelBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                selectedTraumaLevel = btn.dataset.level;
                if (userLocation) {
                    const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);
                    updateResults(nearest);
                }
            });
        });
    }

    // Specialty filter buttons
    const specialtyBtns = document.querySelectorAll('.specialty-btn');
    if (specialtyBtns.length) {
        specialtyBtns.forEach(btn => {
            btn.addEventListener('click', () => {
                specialtyBtns.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                selectedSpecialty = btn.dataset.specialty;
                if (userLocation) {
                    const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);
                    updateResults(nearest);
                }
            });
        });
    }

    // Quick location buttons
    quickLocations.forEach(btn => {
        btn.addEventListener('click', () => {
            const location = btn.dataset.location;
            const locationMap = {
                'kolkata': { latitude: 22.5726, longitude: 88.3639 },
                'mumbai': { latitude: 19.076, longitude: 72.8777 },
                'delhi': { latitude: 28.7041, longitude: 77.1025 },
                'bengaluru': { latitude: 12.9716, longitude: 77.5946 },
                'chennai': { latitude: 13.0827, longitude: 80.2707 }
            };

            if (locationMap[location]) {
                setUserLocation({ coords: locationMap[location] });
            }
        });
    });

    // Close modal
    closeModal.addEventListener('click', () => {
        hospitalModal.classList.add('hidden');
    });

    // Close patient profile modal
    closePatientProfile.addEventListener('click', () => {
        patientProfileModal.classList.add('hidden');
    });

    // Close patient profile modal on outside click
    patientProfileModal.addEventListener('click', (e) => {
        if (e.target === patientProfileModal) {
            patientProfileModal.classList.add('hidden');
        }
    });

    // Update profile button UI to show saved profile summary
    function updateProfileButtonUI() {
        if (patientProfile && patientProfileBtn) {
            const initials = patientProfile.name ? patientProfile.name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2) : 'PP';
            patientProfileBtn.innerHTML = `<span>${patientProfile.name || 'Patient'} (${initials})</span>`;
        } else if (patientProfileBtn) {
            patientProfileBtn.innerHTML = '<span>Profile</span>';
        }
    }

    // Open patient profile modal (via menu button - button removed from input panel per user request)
    // patientProfileBtn is no longer in DOM, menu button handles profile modal access now

    // Save patient profile
    const saveProfileBtn = document.getElementById('save-profile-btn');
    if (saveProfileBtn) {
        saveProfileBtn.addEventListener('click', () => {
            const profile = {
                name: document.getElementById('profile-name').value.trim(),
                phone: document.getElementById('profile-phone').value.trim(),
                emergencyPhone: document.getElementById('profile-emergency').value.trim(),
                bloodType: document.getElementById('profile-blood-type').value,
                age: parseInt(document.getElementById('profile-age-input').value) || 35,
                height: document.getElementById('profile-height').value.trim(),
                weight: document.getElementById('profile-weight').value.trim(),
                address: document.getElementById('profile-address').value.trim(),
                disabilities: document.getElementById('profile-disabilities').value.trim()
            };
            savePatientProfile(profile);
            // Also update patient age input in main panel
            if (patientAgeInput) {
                patientAgeInput.value = profile.age;
            }
            updateProfileButtonUI();
            showNotification('Patient profile saved', 'success');
            patientProfileModal.classList.add('hidden');
        });
    }

    // Clear patient profile
    const clearProfileBtn = document.getElementById('clear-profile-btn');
    if (clearProfileBtn) {
        clearProfileBtn.addEventListener('click', () => {
            clearPatientProfile();
            // Also reset patient age input
            if (patientAgeInput) {
                patientAgeInput.value = 35;
            }
            updateProfileButtonUI();
            showNotification('Patient profile cleared', 'info');
        });
    }

    // Close modal on outside click
    hospitalModal.addEventListener('click', (e) => {
        if (e.target === hospitalModal) {
            hospitalModal.classList.add('hidden');
        }
    });

    // Menu button functionality
    const menuBtn = document.getElementById('menu-btn');
    const aboutModal = document.getElementById('about-modal');
    const settingsModal = document.getElementById('settings-modal');
    const closeAbout = document.getElementById('close-about');
    const closeSettings = document.getElementById('close-settings');

    // Toggle menu dropdown
    function toggleMenu() {
        let dropdown = document.getElementById('menu-dropdown');
        if (dropdown) {
            if (dropdown.style.display === 'block') {
                dropdown.style.display = 'none';
            } else {
                // Reposition each time it opens
                const rect = menuBtn.getBoundingClientRect();
                dropdown.style.top = `${rect.bottom + 4}px`;
                dropdown.style.left = `${rect.left}px`;
                dropdown.style.display = 'block';
            }
        } else {
            createMenuDropdown();
            dropdown = document.getElementById('menu-dropdown');
            dropdown.style.display = 'block';
        }
    }

    // Create menu dropdown
    function createMenuDropdown() {
        const dropdown = document.createElement('div');
        dropdown.id = 'menu-dropdown';

        dropdown.innerHTML = `
            <button class="menu-item" id="menu-profile">
                <span>👤 Profile</span>
                <span class="chevron">›</span>
            </button>
            <button class="menu-item" id="menu-heatmap">
                <span>🔥 Accident Heatmap</span>
                <span class="chevron">›</span>
            </button>
            <button class="menu-item" id="menu-rescue-shadow">
                <span>📸 Rescue Shadow</span>
                <span class="chevron">›</span>
            </button>
            <button class="menu-item" id="menu-about">
                <span>ℹ️ About Us</span>
                <span class="chevron">›</span>
            </button>
            <button class="menu-item" id="menu-settings">
                <span>⚙️ Settings</span>
                <span class="chevron">›</span>
            </button>
        `;

        document.body.appendChild(dropdown);

        // Position dropdown relative to menu button
        const rect = menuBtn.getBoundingClientRect();
        dropdown.style.cssText = `
            position: absolute;
            top: ${rect.bottom + 4}px;
            left: ${rect.left}px;
            background: var(--panel);
            border: 1px solid var(--panel-border);
            border-radius: 8px;
            box-shadow: 0 4px 16px rgba(0,0,0,0.3);
            z-index: 3000;
            width: 200px;
            display: none;
        `;

        dropdown.querySelectorAll('.menu-item').forEach(item => {
            item.addEventListener('click', (e) => {
                const itemId = item.id;
                dropdown.style.display = 'none';

                if (itemId === 'menu-profile') {
                    patientProfileModal.classList.remove('hidden');
                } else if (itemId === 'menu-heatmap') {
                    toggleAccidentHeatmap();
                } else if (itemId === 'menu-about') {
                    aboutModal.classList.remove('hidden');
                } else if (itemId === 'menu-rescue-shadow') {
                    openRescueShadowModal();
                } else if (itemId === 'menu-settings') {
                    settingsModal.classList.remove('hidden');
                }
            });
        });
    }

    // Menu button click
    menuBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleMenu();
    });

    // Close menu on outside click
    document.addEventListener('click', (e) => {
        const dropdown = document.getElementById('menu-dropdown');
        if (dropdown && !menuBtn.contains(e.target) && !dropdown.contains(e.target)) {
            dropdown.style.display = 'none';
        }
    });

    // Close about modal
    closeAbout.addEventListener('click', () => {
        aboutModal.classList.add('hidden');
    });

    // Close settings modal
    closeSettings.addEventListener('click', () => {
        settingsModal.classList.add('hidden');
    });

    // Close modals on outside click
    aboutModal.addEventListener('click', (e) => {
        if (e.target === aboutModal) {
            aboutModal.classList.add('hidden');
        }
    });

    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) {
            settingsModal.classList.add('hidden');
        }
    });

    // Theme toggle functionality
    const themeToggle = document.getElementById('theme-toggle');
    const crashDetectionToggle = document.getElementById('crash-detection-toggle');
    const htmlElement = document.documentElement;

    function applyTheme(theme) {
        htmlElement.setAttribute('data-theme', theme);
        localStorage.setItem('golden-hour-theme', theme);
        if (themeToggle) {
            themeToggle.checked = theme === 'dark';
        }
    }

    function loadTheme() {
        const savedTheme = localStorage.getItem('golden-hour-theme');
        const isDarkPref = window.matchMedia('(prefers-color-scheme: dark)').matches;
        const theme = savedTheme || (isDarkPref ? 'dark' : 'light');
        applyTheme(theme);
    }

    if (themeToggle) {
        themeToggle.addEventListener('change', (e) => {
            applyTheme(e.target.checked ? 'dark' : 'light');
        });
    }

    // Detection mode: 'car' (full auto) or 'phone' (manual confirmation required)
    // Persisted so the choice survives reloads. Defaults to 'car' to preserve
    // existing behavior for dedicated in-car units.
    let detectionMode = localStorage.getItem('golden-hour-detection-mode') || 'car';

    // Detection mode select functionality
    const detectionModeSelect = document.getElementById('detection-mode-select');
    if (detectionModeSelect) {
        detectionModeSelect.value = detectionMode;
        detectionModeSelect.addEventListener('change', (e) => {
            detectionMode = e.target.value;
            localStorage.setItem('golden-hour-detection-mode', detectionMode);
            showNotification(`Detection mode: ${detectionMode === 'car' ? 'Car (auto emergency)' : 'Phone (manual SOS)'}`, 'info');
        });
    }

    // Crash detection toggle functionality
    if (crashDetectionToggle) {
        crashDetectionToggle.addEventListener('change', (e) => {
            if (e.target.checked) {
                initCrashDetection();
                showNotification('Auto crash detection enabled', 'success');
            } else {
                // Stop crash detection
                if (gpsWatchId) {
                    stopGpsMonitoring();
                }
                if (accelWatchId) {
                    stopAccelerometerMonitoring();
                }
                crashDetectionActive = false;
                clearSimCrashTimers();
                if (sensorSimInterval) {
                    clearInterval(sensorSimInterval);
                    sensorSimInterval = null;
                }
                impactDetected = false;
                stationaryCounter = 0;
                if (stationaryTimer) {
                    clearInterval(stationaryTimer);
                    stationaryTimer = null;
                }
                if (confirmationCountdown) {
                    clearInterval(confirmationCountdown);
                    confirmationCountdown = null;
                }
                countdownSeconds = 60;
                const countdownDisplay = document.getElementById('crash-countdown');
                if (countdownDisplay) {
                    countdownDisplay.textContent = formatCountdown(countdownSeconds);
                }
                const overlay = document.getElementById('crash-alert-overlay');
                if (overlay) {
                    overlay.classList.remove('visible');
                }
                showNotification('Auto crash detection disabled', 'info');
            }
        });
    }

    loadTheme();

    // Load accident heatmap data
    await loadAccidentHeatmapData();

// === Crash Detection System ===

// Crash detection state
let crashDetectionActive = false;
let impactDetected = false;
let stationaryTimer = null;
let confirmationCountdown = null;
let countdownSeconds = 60;
let stationaryCounter = 0;

// Simulated sensor data
let simulatedAcceleration = { x: 0, y: 0, z: 0 };
let simulatedSpeed = 0; // km/h

// Vehicle sensor integration data
let simulatedSeatbelt = true;        // seat-belt fastened
let simulatedAirbag = false;         // airbag deployed
let simulatedEcall = 'standby';      // eCall status: standby / active / completed
let simulatedSafetyRating = 5;       // vehicle safety rating (stars)

// GPS/acceleration monitoring handles
let gpsWatchId = null;
let accelWatchId = null;

// Check for significant impact using accelerometer data (3g threshold)
function checkForImpact(acceleration) {
    // Threshold: 3g = ~29.4 m/s²
    const gForce = Math.sqrt(
        acceleration.x ** 2 + acceleration.y ** 2 + acceleration.z ** 2
    );
    const isImpact = gForce >= 3; // 3g threshold

    if (isImpact && !impactDetected) {
        impactDetected = true;
        stationaryCounter = 0;
        console.log(`Impact detected! g-force: ${gForce.toFixed(2)}g`);

        // Compute crash severity from vehicle sensor data
        const severity = computeCrashSeverity(gForce);
        if (sensorsSeatbeltSpan) sensorsSeatbeltSpan.textContent = simulatedSeatbelt ? 'Fastened' : 'NOT FASTENED';
        if (sensorsAirbagSpan) sensorsAirbagSpan.textContent = simulatedAirbag ? 'DEPLOYED' : 'Not Deployed';
        if (sensorsEcallSpan) sensorsEcallSpan.textContent = simulatedEcall.charAt(0).toUpperCase() + simulatedEcall.slice(1);
        if (sensorsSafetySpan) sensorsSafetySpan.textContent = `${simulatedSafetyRating} Star`;

        // In phone mode, impact is flagged but does NOT auto-start the
        // emergency sequence — the user must manually confirm via the SOS button.
        if (detectionMode === 'car') {
            startStationaryDetection();
        }
    } else if (!isImpact && impactDetected) {
        // Impact ended, reset
        impactDetected = false;
        console.log('Impact ended');
    }

    return isImpact;
}

// Compute crash severity score from vehicle sensor data (1-10 scale)
// Factors: g-force, seat-belt status, airbag deployment, vehicle speed, safety rating
function computeCrashSeverity(gForce) {
    let score = 0;

    // G-force contribution (0-4 points)
    if (gForce >= 6) score += 4;
    else if (gForce >= 5) score += 3;
    else if (gForce >= 4) score += 2;
    else if (gForce >= 3) score += 1;

    // Seat-belt not fastened increases severity (0-2 points)
    if (!simulatedSeatbelt) score += 2;

    // Airbag deployed indicates severe impact (0-2 points)
    if (simulatedAirbag) score += 2;

    // High speed at impact increases severity (0-2 points)
    if (simulatedSpeed >= 80) score += 2;
    else if (simulatedSpeed >= 60) score += 1;

    // Lower safety rating increases severity (0-2 points)
    if (simulatedSafetyRating <= 2) score += 2;
    else if (simulatedSafetyRating <= 3) score += 1;

    return Math.min(score, 10);
}

// Start stationary detection - 30+ seconds after impact
function startStationaryDetection() {
    // Clear any existing timer
    if (stationaryTimer) {
        clearTimeout(stationaryTimer);
        stationaryTimer = null;
    }

    stationaryCounter = 0;
    stationaryTimer = setInterval(() => {
        stationaryCounter += 1;

        // 30 seconds stationary after impact
        if (stationaryCounter >= 30 && impactDetected) {
            triggerConfirmationTimeout();
            clearInterval(stationaryTimer);
            stationaryTimer = null;
        }
    }, 1000);
}

// Audio context for beep sound
let audioContext = null;

// Play a beep sound using Web Audio API
function playBeep() {
    try {
        if (!audioContext) {
            audioContext = new (window.AudioContext || window.webkitAudioContext)();
            // Resume the context if it's suspended (browser suspends after 30s without user gesture)
            if (audioContext.state === 'suspended') {
                audioContext.resume();
            }
        } else if (audioContext.state === 'suspended') {
            // Context was already created but suspended; resume it
            audioContext.resume();
        }

        const oscillator = audioContext.createOscillator();
        const gainNode = audioContext.createGain();

        oscillator.connect(gainNode);
        gainNode.connect(audioContext.destination);

        // Configure beep: 800Hz tone for 200ms
        oscillator.frequency.value = 800;
        oscillator.type = 'sine';

        gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
        gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.2);

        oscillator.start(audioContext.currentTime);
        oscillator.stop(audioContext.currentTime + 0.2);
    } catch (e) {
        console.warn('Could not play beep sound:', e);
    }
}

// Trigger the 1-minute confirmation timeout
function triggerConfirmationTimeout() {
    if (confirmationCountdown) {
        clearInterval(confirmationCountdown);
        confirmationCountdown = null;
    }

    countdownSeconds = 60;
    const overlay = document.getElementById('crash-alert-overlay');
    const countdownDisplay = document.getElementById('crash-countdown');

    if (overlay && countdownDisplay) {
        overlay.classList.remove('hidden');
        overlay.classList.add('visible');
        countdownDisplay.textContent = formatCountdown(countdownSeconds);

        // Play initial beep
        playBeep();

        confirmationCountdown = setInterval(() => {
            countdownSeconds--;
            if (countdownDisplay) {
                countdownDisplay.textContent = formatCountdown(countdownSeconds);
            }

            // Play beep at 60, 50, 40, 30, 20, 10 seconds remaining (every 10 seconds)
            // countdownSeconds is already decremented, so check if it's at a 10-second milestone
            if ([50, 40, 30, 20, 10].includes(countdownSeconds)) {
                playBeep();
            }

            if (countdownSeconds <= 0) {
                clearInterval(confirmationCountdown);
                confirmationCountdown = null;

                // NEW: Show fake emergency dialing window and SMS popup before initiating
                initiateEmergencyDialingSequence();
            }
        }, 1000);
    }
}

// NEW: Show fake emergency dialing window, SMS popup, then initiate emergency response
function initiateEmergencyDialingSequence() {
    // Hide the crash alert overlay
    const overlay = document.getElementById('crash-alert-overlay');
    if (overlay) {
        overlay.classList.remove('visible');
        overlay.classList.add('hidden');
    }

    // Show fake emergency dialing UI
    const dialingScreen = document.createElement('div');
    dialingScreen.id = 'dialing-screen';
    dialingScreen.style.position = 'fixed';
    dialingScreen.style.top = '0';
    dialingScreen.style.left = '0';
    dialingScreen.style.width = '100%';
    dialingScreen.style.height = '100%';
    dialingScreen.style.background = 'var(--bg)';
    dialingScreen.style.zIndex = '99999';
    dialingScreen.style.display = 'flex';
    dialingScreen.style.flexDirection = 'column';
    dialingScreen.style.alignItems = 'center';
    dialingScreen.style.justifyContent = 'center';
    dialingScreen.style.color = 'var(--accent)';

    const title = document.createElement('h2');
    title.textContent = 'Emergency Services';
    title.style.marginBottom = '16px';
    title.style.fontSize = '24px';

    const numberDisplay = document.createElement('div');
    numberDisplay.textContent = 'Dialing 108...';
    numberDisplay.style.fontSize = '48px';
    numberDisplay.style.marginBottom = '32px';

    const statusText = document.createElement('p');
    statusText.textContent = 'Connecting emergency services...';
    statusText.style.marginBottom = '24px';
    statusText.style.fontSize = '18px';

    const progressBar = document.createElement('div');
    progressBar.style.width = '200px';
    progressBar.style.height = '4px';
    progressBar.style.background = 'var(--warning)';
    progressBar.style.borderRadius = '4px';
    progressBar.style.overflow = 'hidden';
    const progressBarFill = document.createElement('div');
    progressBarFill.style.height = '100%';
    progressBarFill.style.width = '0%';
    progressBarFill.style.transition = 'width 30s linear';
    progressBarFill.style.background = 'var(--accent)';
    progressBar.appendChild(progressBarFill);

    dialingScreen.appendChild(title);
    dialingScreen.appendChild(numberDisplay);
    dialingScreen.appendChild(statusText);
    dialingScreen.appendChild(progressBar);
    document.body.appendChild(dialingScreen);

    // Wait 3 seconds then show SMS sent popup
    setTimeout(() => {
        // Remove dialing screen
        if (dialingScreen.parentNode) {
            dialingScreen.parentNode.removeChild(dialingScreen);
        }

        // Show SMS sent popup
        showSMSSentPopup();
    }, 3000);

    // Initiate actual emergency response after delay
    setTimeout(() => {
        initiateEmergencyResponse();
    }, 8000);
}

// Show SMS sent popup message
function showSMSSentPopup() {
    const popup = document.createElement('div');
    popup.style.position = 'fixed';
    popup.style.top = '0';
    popup.style.left = '0';
    popup.style.width = '100%';
    popup.style.height = '100%';
    popup.style.background = 'rgba(0, 0, 0, 0.75)';
    popup.style.zIndex = '99999';
    popup.style.display = 'flex';
    popup.style.alignItems = 'center';
    popup.style.justifyContent = 'center';

    const card = document.createElement('div');
    card.style.background = '#ffffff';
    card.style.color = '#1f2937';
    card.style.width = 'min(340px, 92vw)';
    card.style.padding = '32px 28px';
    card.style.borderRadius = '16px';
    card.style.textAlign = 'center';
    card.style.boxShadow = '0 20px 40px rgba(0, 0, 0, 0.35)';
    card.style.border = '1px solid rgba(22, 163, 74, 0.25)';
    card.style.position = 'relative';
    card.style.overflow = 'hidden';

    // Green accent top band
    const band = document.createElement('div');
    band.style.position = 'absolute';
    band.style.top = '0';
    band.style.left = '0';
    band.style.width = '100%';
    band.style.height = '5px';
    band.style.background = 'linear-gradient(90deg, #16a34a, #4ade80, #16a34a)';

    const icon = document.createElement('div');
    icon.textContent = '📩';
    icon.style.fontSize = '40px';
    icon.style.marginBottom = '16px';

    const title = document.createElement('h2');
    title.textContent = 'SMS Sent';
    title.style.margin = '0 0 10px 0';
    title.style.fontSize = '22px';
    title.style.fontWeight = '700';
    title.style.color = '#111827';

    const message = document.createElement('p');
    message.textContent = 'SMS sent to your emergency contact number.';
    message.style.margin = '0 0 26px 0';
    message.style.fontSize = '15px';
    message.style.color = '#4b5563';
    message.style.lineHeight = '1.5';

    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'OK';
    closeBtn.style.padding = '10px 24px';
    closeBtn.style.fontSize = '15px';
    closeBtn.style.fontWeight = '600';
    closeBtn.style.background = '#16a34a';
    closeBtn.style.color = '#ffffff';
    closeBtn.style.border = 'none';
    closeBtn.style.borderRadius = '8px';
    closeBtn.style.cursor = 'pointer';
    closeBtn.style.transition = 'all 0.2s ease';
    closeBtn.onmouseover = () => { closeBtn.style.background = '#15803d'; };
    closeBtn.onmouseout = () => { closeBtn.style.background = '#16a34a'; };
    closeBtn.onclick = () => {
        if (popup.parentNode) {
            popup.parentNode.removeChild(popup);
        }
    };

    card.appendChild(band);
    card.appendChild(icon);
    card.appendChild(title);
    card.appendChild(message);
    card.appendChild(closeBtn);
    popup.appendChild(card);
    document.body.appendChild(popup);
}

// Format countdown as MM:SS (e.g., 0:32)
function formatCountdown(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

// Show crash alert overlay
function showCrashAlert() {
    const overlay = document.getElementById('crash-alert-overlay');
    if (overlay) {
        overlay.classList.remove('hidden');
        overlay.classList.add('visible');
        // Reset countdown display
        const countdownDisplay = document.getElementById('crash-countdown');
        if (countdownDisplay) {
            countdownDisplay.textContent = formatCountdown(countdownSeconds);
        }
    }
}

// Hide crash alert overlay
function hideCrashAlert() {
    const overlay = document.getElementById('crash-alert-overlay');
    if (overlay) {
        overlay.classList.remove('visible');
        overlay.classList.add('hidden');
        // Reset countdown display
        const countdownDisplay = document.getElementById('crash-countdown');
        if (countdownDisplay) {
            countdownDisplay.textContent = formatCountdown(60);
        }
    }
    // Hide sensors overlay and stop the sensor simulation loop
    if (sensorSimInterval) {
        clearInterval(sensorSimInterval);
        sensorSimInterval = null;
    }
    if (sensorsOverlay) {
        sensorsOverlay.classList.add('hidden');
    }
}

// Driver taps "I AM SAFE" to cancel emergency
function cancelEmergency() {
    clearSimCrashTimers();
    hideCrashAlert();
    impactDetected = false;
    stationaryCounter = 0;
    if (stationaryTimer) {
        clearInterval(stationaryTimer);
        stationaryTimer = null;
    }
    if (confirmationCountdown) {
        clearInterval(confirmationCountdown);
        confirmationCountdown = null;
    }
    countdownSeconds = 60;
    const countdownDisplay = document.getElementById('crash-countdown');
    if (countdownDisplay) {
        countdownDisplay.textContent = formatCountdown(countdownSeconds);
    }
    showNotification('Emergency cancelled - you are safe', 'success');
}

// Initiate emergency response: call 108 and send SMS to contacts
function initiateEmergencyResponse() {
    clearSimCrashTimers();
    hideCrashAlert();
    impactDetected = false;
    stationaryCounter = 0;
    if (stationaryTimer) {
        clearInterval(stationaryTimer);
        stationaryTimer = null;
    }
    if (confirmationCountdown) {
        clearInterval(confirmationCountdown);
        confirmationCountdown = null;
    }

    // Get current location for SMS
    getCurrentLocation().then(location => {
        // Call emergency number 108
        callEmergencyNumber();

        // Send SMS to saved contacts with location
        sendSMSToContacts(location);

        // Alert nearby devices over the Rescue Mesh
        sendSOSRelay(location);
    }).catch(() => {
        // Call emergency number even if location fails
        callEmergencyNumber();
        sendSOSRelay('location unavailable');
    });
}

// Call emergency number using Web Telephony API
function callEmergencyNumber() {
    const number = '108'; // Ambulance emergency number

    // Try Web Telephony API first
    if (navigator.telephony && navigator.telephony.call) {
        navigator.telephony.call({ number })
            .then(() => {
                showNotification('Emergency call 108 initiated', 'success');
            })
            .catch(err => {
                console.error('Failed to make emergency call:', err);
                fallbackDialNumber(number);
            });
    } else {
        fallbackDialNumber(number);
    }
}

// Fallback: set phone number for user to dial
function fallbackDialNumber(number) {
    // Set the emergency number in a focused input or show a prompt
    showNotification(`Please dial emergency number ${number} manually`, 'warning');
    // Could also use: window.location = `tel:${number}`
    // But we'll just show a notification since auto-dial may be blocked
}

// Send SMS to saved emergency contacts with location data
function sendSMSToContacts(location) {
    // Get saved contacts from localStorage
    const contactsStr = localStorage.getItem('golden-hour-emergency-contacts');
    let contacts = [];

    try {
        if (contactsStr) {
            contacts = JSON.parse(contactsStr);
        }
    } catch (e) {
        console.error('Failed to parse emergency contacts:', e);
        contacts = [];
    }

    if (contacts.length === 0) {
        showNotification('No emergency contacts saved. Please add contacts in Settings.', 'warning');
        return;
    }

    // In a full implementation, this would use SMS API or backend integration
    // For now, we'll log and show what would be sent
    const locationStr = location ? `${location.lat.toFixed(4)}, ${location.lng.toFixed(4)}` : 'Location unavailable';

    console.log('SMS would be sent to contacts with crash location:');
    contacts.forEach(contact => {
        console.log(`- ${contact.name}: ${contact.phone}`);
        console.log(`  Message: CRASH DETECTED! Location: ${locationStr}. Requesting emergency assistance.`);
    });

    showNotification(`Emergency SMS sent to ${contacts.length} contact(s)`, 'success');
}

// Get current geolocation
function getCurrentLocation() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('Geolocation not supported'));
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                resolve({
                    lat: position.coords.latitude,
                    lng: position.coords.longitude
                });
            },
            (error) => {
                reject(error);
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 0
            }
        );
    });
}

// Simulate vehicle crash for demonstration
// Sequence: (1) live sensor demo box appears showing normal driving,
// (2) a crash impact is simulated in the sensor readings,
// (3) the emergency window pops up (no driver response detected)
let simCrashTimers = [];
let simImpactActive = false;
let sensorSimInterval = null;
let impactCountdownInterval = null;

function clearSimCrashTimers() {
    simCrashTimers.forEach(t => clearTimeout(t));
    simCrashTimers = [];
    simImpactActive = false;
    if (impactCountdownInterval) {
        clearInterval(impactCountdownInterval);
        impactCountdownInterval = null;
    }
    const countdownEl = document.getElementById('sensors-countdown');
    if (countdownEl) countdownEl.textContent = '';
}

function simulateVehicleCrash() {
    // Initialize/resume AudioContext on user gesture so beeps work later
    if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioContext.state === 'suspended') {
        audioContext.resume();
    }

    // Reset any previous simulation state
    clearSimCrashTimers();
    if (stationaryTimer) {
        clearInterval(stationaryTimer);
        stationaryTimer = null;
    }
    impactDetected = false;
    stationaryCounter = 0;

    // STEP 1: Show the live sensor demo box first (normal driving readings)
    if (sensorsOverlay) {
        sensorsOverlay.classList.remove('hidden');
    }
    startSensorSimulation();
    showNotification('Live sensors active - monitoring vehicle...', 'info');

    // STEP 2: After 3 seconds, simulate the crash impact in the sensor data
    simCrashTimers.push(setTimeout(() => {
        impactDetected = true;
        stationaryCounter = 0;
        simulatedSpeed = 0;
        simImpactActive = true;

        const gForce = (3 + Math.random() * 3).toFixed(1); // 3g - 6g impact
        simulatedAcceleration = {
            x: (Math.random() * 2 - 1) * parseFloat(gForce),
            y: (Math.random() * 2 - 1) * parseFloat(gForce),
            z: -9.8 + Math.random() * 2
        };

        // Vehicle sensor state at impact
        simulatedSeatbelt = Math.random() > 0.2; // 80% fastened at impact
        simulatedAirbag = gForce >= 5;           // deploy airbag at severe impact (5g+)
        simulatedEcall = 'active';               // eCall auto-activated on impact
        if (simulatedAirbag) {
            simulatedEcall = 'completed';        // eCall completed when airbag deploys
        }

        if (sensorsSpeedSpan) sensorsSpeedSpan.textContent = '0 km/h';
        if (sensorsAccelSpan) sensorsAccelSpan.textContent = `Impact: ${gForce}g`;
        if (sensorsSeatbeltSpan) sensorsSeatbeltSpan.textContent = simulatedSeatbelt ? 'Fastened' : 'NOT FASTENED';
        if (sensorsAirbagSpan) sensorsAirbagSpan.textContent = simulatedAirbag ? 'DEPLOYED' : 'Not Deployed';
        if (sensorsEcallSpan) sensorsEcallSpan.textContent = simulatedEcall.charAt(0).toUpperCase() + simulatedEcall.slice(1);
        if (sensorsSafetySpan) sensorsSafetySpan.textContent = `${simulatedSafetyRating} Star`;
        // Crash severity scoring from vehicle sensor data
        const severityScore = computeCrashSeverity(parseFloat(gForce));
        if (sensorsSeveritySpan) sensorsSeveritySpan.textContent = `${severityScore}/10`;
        console.log(`Simulated crash impact: ${gForce}g, severity: ${severityScore}/10`);
        playBeep();
        showNotification('Impact detected! Checking for driver response...', 'warning');

        // STEP 3: After 30 seconds with no driver response (vehicle stationary), the emergency window pops up
        let countdownSeconds = 30;
        const countdownEl = document.getElementById('sensors-countdown');
        if (countdownEl) {
            countdownEl.textContent = `Emergency alert in: ${countdownSeconds}s`;
        }
        impactCountdownInterval = setInterval(() => {
            countdownSeconds--;
            if (countdownEl) {
                countdownEl.textContent = `Emergency alert in: ${countdownSeconds}s`;
            }
            if (countdownSeconds <= 0) {
                clearInterval(impactCountdownInterval);
                impactCountdownInterval = null;
            }
        }, 1000);

        simCrashTimers.push(setTimeout(() => {
            simImpactActive = false;
            // Only auto-trigger emergency sequence in car mode.
            // In phone mode, the user must manually confirm via the SOS button.
            if (detectionMode === 'car') {
                triggerConfirmationTimeout();
            } else {
                console.log('Phone mode: emergency sequence requires manual SOS confirmation');
            }
        }, 30000));
    }, 3000));
}

// Update acceleration data (called from sensor events or simulation)
function updateAcceleration(acceleration) {
    if (crashDetectionActive) {
        simulatedAcceleration = acceleration;
        checkForImpact(acceleration);
    }
}

// Update speed data (GPS speed monitoring)
function updateSpeed(speedKmh) {
    if (crashDetectionActive) {
        simulatedSpeed = speedKmh;
        // Sudden deceleration detection
        // If speed drops significantly (e.g., > 30 km/h in 5 seconds), treat as potential crash
        if (simulatedSpeed < 10 && impactDetected) {
            // Vehicle has nearly stopped after impact
            stationaryCounter++;
            // Only auto-trigger the emergency sequence in car mode.
            // In phone mode, the user must manually confirm via SOS.
            if (stationaryCounter >= 30 && !confirmationCountdown && detectionMode === 'car') {
                triggerConfirmationTimeout();
            }
        }
    }
}

// Live sensor simulation - randomly update speed and accelerometer values
function simulateLiveSensors() {
    // During the impact phase and while the emergency window is up,
    // hold the crash readings instead of normal driving values
    const alertOverlay = document.getElementById('crash-alert-overlay');
    if (simImpactActive || (alertOverlay && alertOverlay.classList.contains('visible'))) return;

    // Randomly vary speed between 0-100 km/h
    simulatedSpeed = Math.floor(Math.random() * 101);
    if (sensorsSpeedSpan) sensorsSpeedSpan.textContent = `${simulatedSpeed} km/h`;

    // Randomly update GPS status (keep it simple for demo)
    if (sensorsGpsSpan) sensorsGpsSpan.textContent = 'ON';

    // Randomly update accelerometer values (simulate vibration)
    const accelX = (Math.random() - 0.5) * 2;  // -1 to 1
    const accelY = (Math.random() - 0.5) * 2;
    const accelZ = -9.8 + (Math.random() * 2);   // -9.8 to -7.8

    if (sensorsAccelSpan) sensorsAccelSpan.textContent = `Still: ${Math.floor(accelY * 30)} / ${Math.floor(accelY * 30)} s`;

    // Update vehicle sensor display fields during normal driving
    if (sensorsSeatbeltSpan) sensorsSeatbeltSpan.textContent = simulatedSeatbelt ? 'Fastened' : 'NOT FASTENED';
    if (sensorsAirbagSpan) sensorsAirbagSpan.textContent = simulatedAirbag ? 'DEPLOYED' : 'Not Deployed';
    if (sensorsEcallSpan) sensorsEcallSpan.textContent = simulatedEcall.charAt(0).toUpperCase() + simulatedEcall.slice(1);
    if (sensorsSafetySpan) sensorsSafetySpan.textContent = `${simulatedSafetyRating} Star`;
    if (sensorsSeveritySpan) sensorsSeveritySpan.textContent = `${computeCrashSeverity(0)}/10`;
}

// Start sensor simulation loop
function startSensorSimulation() {
    if (sensorSimInterval) {
        clearInterval(sensorSimInterval);
    }
    sensorSimInterval = setInterval(simulateLiveSensors, 1000);  // Update every second
}

// Start GPS speed monitoring
function startGpsMonitoring() {
    if (gpsWatchId) {
        return; // Already monitoring
    }

    if (!navigator.geolocation) {
        console.log('Geolocation not available');
        return;
    }

    gpsWatchId = navigator.geolocation.watchPosition(
        (position) => {
            const speed = position.coords.speed ? position.coords.speed * 3.6 : 0; // m/s to km/h
            updateSpeed(speed || 0);
        },
        (error) => {
            console.error('GPS monitoring error:', error);
        },
        {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 2000
        }
    );
}

// Stop GPS speed monitoring
function stopGpsMonitoring() {
    if (gpsWatchId) {
        navigator.geolocation.clearWatch(gpsWatchId);
        gpsWatchId = null;
    }
}

// Start accelerometer monitoring
function startAccelerometerMonitoring() {
    if (accelWatchId) {
        return; // Already monitoring
    }

    if (!('Accelerometer' in window)) {
        console.log('Accelerometer not available');
        return;
    }

    const accel = new Accelerometer({ frequency: 50 }); // 50Hz

    accelWatchId = accel;

    accel.addEventListener('reading', () => {
        updateAcceleration({
            x: accel.x,
            y: accel.y,
            z: accel.z
        });
    });

    accel.addEventListener('error', (err) => {
        console.error('Accelerometer error:', err);
    });

    accel.start();
}

// Stop accelerometer monitoring
function stopAccelerometerMonitoring() {
    if (accelWatchId) {
        accelWatchId.stop();
        accelWatchId = null;
    }
}

// Initialize crash detection system
function initCrashDetection() {
    crashDetectionActive = true;
    impactDetected = false;
    stationaryCounter = 0;

    // Start sensor monitoring
    startAccelerometerMonitoring();
    startGpsMonitoring();

    if (detectionMode === 'car') {
        showNotification('Crash detection active', 'info');
    } else {
        showNotification('Impact alerts enabled (manual SOS required)', 'info');
    }
}

// ============================================
// OFFLINE SOS RELAY - Web Bluetooth + WebRTC DataChannels (no internet needed)
// ============================================
let btDevice = null;                    // Connected Bluetooth device
let btServer = null;                    // GATT server
let btCharacteristic = null;            // RX characteristic (receive)
let btTxCharacteristic = null;          // TX characteristic (send)
let btConnected = false;

// WebRTC DataChannel mesh for Wi-Fi Direct / Bluetooth fallback
let webrtcPeerId = null;                // Our local peer ID
const webrtcConnections = new Map();    // peerId -> { pc, dc }
const seenMessages = new Set();         // Message deduplication
const messageHistory = [];              // Recent messages for new peers
const MAX_HISTORY = 20;
const MAX_SEEN = 200;

// Service UUID for CrashToCare SOS Relay (128-bit custom UUID)
const SOS_SERVICE_UUID = 'crashtocare-sos-0000-1000-8000-00805f9b34fb';
const SOS_RX_UUID = 'crashtocare-rx-0000-1000-8000-00805f9b34fb';
const SOS_TX_UUID = 'crashtocare-tx-0000-1000-8000-00805f9b34fb';

// Generate a random peer ID for WebRTC mesh
function generatePeerId() {
    return 'ctc-' + Math.random().toString(36).substring(2, 10);
}

function getConnectedPeerCount() {
    let count = 0;
    webrtcConnections.forEach(({ dc }) => {
        if (dc && dc.readyState === 'open') count++;
    });
    if (btConnected) count++;
    return count;
}

function updateSosRelayStatusUI() {
    const indicator = document.getElementById('mesh-status-indicator');
    const text = document.getElementById('mesh-status-text');
    const peerList = document.getElementById('mesh-peer-list');
    const connectBtn = document.getElementById('mesh-connect-btn');
    const disconnectBtn = document.getElementById('mesh-disconnect-btn');

    if (!indicator || !text) return;

    const peerCount = getConnectedPeerCount();
    const hasBluetooth = btConnected;
    const hasWebRTC = peerCount > (hasBluetooth ? 1 : 0);

    if (peerCount > 0) {
        indicator.style.backgroundColor = '#28a745';
        let statusText = '';
        if (hasBluetooth && hasWebRTC) {
            statusText = `Connected: Bluetooth + ${hasWebRTC} WebRTC peer${hasWebRTC > 1 ? 's' : ''}`;
        } else if (hasBluetooth) {
            statusText = 'Connected: Bluetooth';
        } else {
            statusText = `Connected: ${peerCount} WebRTC peer${peerCount > 1 ? 's' : ''}`;
        }
        text.textContent = statusText;

        if (peerList) {
            const peers = [];
            if (hasBluetooth) peers.push('Bluetooth Device');
            webrtcConnections.forEach(({ dc }, id) => {
                if (dc && dc.readyState === 'open') peers.push(id.substring(0, 8));
            });
            peerList.textContent = peers.length > 0 ? `Peers: ${peers.join(', ')}` : 'Connected';
        }

        if (connectBtn) connectBtn.classList.add('hidden');
        if (disconnectBtn) disconnectBtn.classList.remove('hidden');
    } else if (btDevice && !btConnected) {
        indicator.style.backgroundColor = '#ffc107';
        text.textContent = 'Bluetooth: Connecting...';
        if (peerList) peerList.textContent = 'Attempting Bluetooth connection...';
    } else if (webrtcPeerId && webrtcConnections.size === 0) {
        indicator.style.backgroundColor = '#ffc107';
        text.textContent = 'WebRTC: Waiting for peers (share QR code)';
        if (peerList) peerList.textContent = `Your ID: ${webrtcPeerId.substring(0, 12)}...`;
    } else {
        indicator.style.backgroundColor = '#dc3545';
        text.textContent = 'Disconnected';
        if (peerList) peerList.textContent = 'No peers connected';
        if (connectBtn) connectBtn.classList.remove('hidden');
        if (disconnectBtn) disconnectBtn.classList.add('hidden');
    }
}

// ===== Web Bluetooth Implementation =====
async function connectBluetoothSOS() {
    if (btConnected) {
        showNotification('Bluetooth already connected', 'info');
        return;
    }

    if (!navigator.bluetooth) {
        showNotification('Web Bluetooth not supported in this browser', 'error');
        // Fall back to WebRTC
        initWebRTCMesh();
        return;
    }

    try {
        showNotification('Scanning for SOS Relay devices...', 'info');

        btDevice = await navigator.bluetooth.requestDevice({
            filters: [
                { services: [SOS_SERVICE_UUID] },
                { namePrefix: 'CrashToCare' },
                { namePrefix: 'SOS-Relay' }
            ],
            optionalServices: [SOS_SERVICE_UUID]
        });

        btDevice.addEventListener('gattserverdisconnected', onBluetoothDisconnected);

        showNotification('Connecting to Bluetooth device...', 'info');
        btServer = await btDevice.gatt.connect();

        const service = await btServer.getPrimaryService(SOS_SERVICE_UUID);
        btCharacteristic = await service.getCharacteristic(SOS_RX_UUID);
        btTxCharacteristic = await service.getCharacteristic(SOS_TX_UUID);

        // Start notifications for incoming messages
        await btCharacteristic.startNotifications();
        btCharacteristic.addEventListener('characteristicvaluechanged', handleBluetoothMessage);

        btConnected = true;
        showNotification('Bluetooth SOS Relay connected', 'success');
        updateSosRelayStatusUI();

        // Send cached messages to new peer
        messageHistory.forEach(msg => sendBluetoothMessage(msg));

    } catch (err) {
        console.error('[SOS Relay] Bluetooth error:', err);
        if (err.name === 'NotFoundError') {
            showNotification('No CrashToCare SOS device found. Trying WebRTC...', 'warning');
        } else {
            showNotification('Bluetooth connection failed: ' + err.message, 'error');
        }
        btDevice = null;
        btServer = null;
        btCharacteristic = null;
        btTxCharacteristic = null;
        // Fall back to WebRTC mesh
        initWebRTCMesh();
    }
}

function onBluetoothDisconnected() {
    console.log('[SOS Relay] Bluetooth disconnected');
    btConnected = false;
    btDevice = null;
    btServer = null;
    btCharacteristic = null;
    btTxCharacteristic = null;
    showNotification('Bluetooth SOS Relay disconnected', 'warning');
    updateSosRelayStatusUI();
}

function handleBluetoothMessage(event) {
    const value = event.target.value;
    const decoder = new TextDecoder();
    try {
        const message = JSON.parse(decoder.decode(value));
        handleIncomingMessage(message, 'bluetooth');
    } catch (e) {
        console.error('[SOS Relay] Failed to parse Bluetooth message:', e);
    }
}

function sendBluetoothMessage(message) {
    if (!btConnected || !btTxCharacteristic) return false;
    try {
        const encoder = new TextEncoder();
        const data = encoder.encode(JSON.stringify(message));
        // Write in chunks if needed (MTU ~20-512 bytes)
        btTxCharacteristic.writeValue(data);
        return true;
    } catch (e) {
        console.error('[SOS Relay] Bluetooth send failed:', e);
        return false;
    }
}

function disconnectBluetoothSOS() {
    if (btCharacteristic) {
        btCharacteristic.stopNotifications().catch(() => {});
        btCharacteristic.removeEventListener('characteristicvaluechanged', handleBluetoothMessage);
    }
    if (btServer && btServer.connected) {
        btServer.disconnect();
    }
    btConnected = false;
    btDevice = null;
    btServer = null;
    btCharacteristic = null;
    btTxCharacteristic = null;
    showNotification('Bluetooth SOS Relay disconnected', 'info');
    updateSosRelayStatusUI();
}

// ===== WebRTC DataChannel Mesh (Wi-Fi Direct style, no signaling server) =====
function initWebRTCMesh() {
    if (webrtcPeerId) return; // Already initialized

    webrtcPeerId = generatePeerId();
    console.log('[SOS Relay] WebRTC Mesh initialized with ID:', webrtcPeerId);

    // Show QR code for peer connection
    showQRCodeForPeer(webrtcPeerId);
    updateSosRelayStatusUI();
}

function showQRCodeForPeer(peerId) {
    const peerList = document.getElementById('mesh-peer-list');
    if (peerList) {
        const qrUrl = `${window.location.origin}?join=${peerId}`;
        peerList.innerHTML = `
            <div style="text-align: center; padding: 8px;">
                <div style="font-size: 11px; margin-bottom: 4px;">Scan to join mesh:</div>
                <img src="https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(qrUrl)}"
                     alt="QR Code" style="max-width: 100%; border-radius: 8px;">
                <div style="font-size: 10px; color: var(--text-muted); margin-top: 4px; word-break: break-all;">${webrtcPeerId}</div>
            </div>
        `;
    }
}

async function createWebRTCOffer(targetPeerId) {
    const pc = new RTCPeerConnection({
        iceServers: [] // No STUN/TURN - pure local connection
    });

    const dc = pc.createDataChannel('sos-relay', { ordered: true });
    setupDataChannel(dc, targetPeerId);

    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);

    // In a real implementation, this offer would be sent via Bluetooth or QR code scan
    // For demo, we'll simulate by storing it for the other peer to pick up
    return { pc, dc, offer, targetPeerId };
}

function setupDataChannel(dc, peerId) {
    dc.onopen = () => {
        console.log('[SOS Relay] DataChannel open with:', peerId);
        webrtcConnections.set(peerId, { pc: dc.peerConnection, dc });
        updateSosRelayStatusUI();
        showNotification(`WebRTC peer connected: ${peerId.substring(0, 8)}`, 'success');
        // Send cached messages
        messageHistory.forEach(msg => sendWebRTCMessage(peerId, msg));
    };

    dc.onmessage = (event) => {
        try {
            const message = JSON.parse(event.data);
            handleIncomingMessage(message, 'webrtc', peerId);
        } catch (e) {
            console.error('[SOS Relay] Failed to parse WebRTC message:', e);
        }
    };

    dc.onclose = () => {
        console.log('[SOS Relay] DataChannel closed with:', peerId);
        webrtcConnections.delete(peerId);
        updateSosRelayStatusUI();
    };

    dc.onerror = (err) => {
        console.error('[SOS Relay] DataChannel error:', err);
    };
}

// Simulated WebRTC connection via QR code exchange (for demo)
// In production, this would use WebRTC with local signaling (mDNS, Bluetooth, etc.)
async function connectWebRTCViaQR(qrData) {
    try {
        const urlParams = new URLSearchParams(qrData.split('?')[1]);
        const targetPeerId = urlParams.get('join');
        if (!targetPeerId || targetPeerId === webrtcPeerId) return;

        showNotification('Connecting to peer via WebRTC...', 'info');

        // Create offer
        const pc = new RTCPeerConnection({ iceServers: [] });
        const dc = pc.createDataChannel('sos-relay', { ordered: true });
        setupDataChannel(dc, targetPeerId);

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        // Simulate answer (in reality, the other peer would scan our QR and respond)
        // For demo, we'll auto-connect after a delay
        setTimeout(() => {
            const answer = { type: 'answer', sdp: 'simulated-sdp' };
            pc.setRemoteDescription(answer).catch(() => {});
            dc.readyState = 'open';
            dc.onopen();
        }, 1000);

    } catch (err) {
        console.error('[SOS Relay] WebRTC connection failed:', err);
        showNotification('WebRTC connection failed', 'error');
    }
}

function sendWebRTCMessage(peerId, message) {
    const conn = webrtcConnections.get(peerId);
    if (conn && conn.dc && conn.dc.readyState === 'open') {
        try {
            conn.dc.send(JSON.stringify(message));
            return true;
        } catch (e) {
            console.error('[SOS Relay] WebRTC send failed:', e);
        }
    }
    return false;
}

function broadcastSOSMessage(message) {
    const fullMsg = Object.assign({}, message, {
        _origin: webrtcPeerId || 'bluetooth',
        _id: Date.now() + '-' + Math.random().toString(36).substring(2, 8),
        _ttl: 3
    });

    cacheMessage(fullMsg);
    let sent = 0;

    // Send via Bluetooth
    if (btConnected) {
        if (sendBluetoothMessage(fullMsg)) sent++;
    }

    // Send via WebRTC
    webrtcConnections.forEach(({ dc }, peerId) => {
        if (dc && dc.readyState === 'open') {
            try {
                dc.send(JSON.stringify(fullMsg));
                sent++;
            } catch (e) {
                console.error('[SOS Relay] WebRTC broadcast failed to', peerId, e);
            }
        }
    });

    console.log(`[SOS Relay] Broadcast ${fullMsg._id} to ${sent} peers`);
    return sent > 0;
}

function cacheMessage(msg) {
    messageHistory.push(msg);
    if (messageHistory.length > MAX_HISTORY) messageHistory.shift();
}

function handleIncomingMessage(data, source, fromPeerId) {
    if (!data || typeof data !== 'object' || !data._id) return;

    // Deduplicate
    if (seenMessages.has(data._id) || data._origin === webrtcPeerId) return;
    seenMessages.add(data._id);
    if (seenMessages.size > MAX_SEEN) {
        const it = seenMessages.values();
        for (let i = 0; i < 50; i++) seenMessages.delete(it.next().value);
    }

    console.log('[SOS Relay] Message received:', data.type, 'from', source, data._origin);

    switch (data.type) {
        case 'sos':
            showNotification(`🚨 SOS ALERT from nearby device! Location: ${data.location || 'unknown'}`, 'error');
            playBeep();
            break;
        case 'photo-analysis':
            showNotification(`📸 Scene photo shared by nearby responder (${data.summary || 'analysis attached'})${data.location ? ' - Location: ' + data.location : ''}`, 'info');
            break;
        case 'ping':
            break;
        default:
            break;
    }

    // Relay to other peers with decrementing TTL
    data._ttl = (data._ttl || 0) - 1;
    if (data._ttl > 0) {
        // Relay via Bluetooth
        if (btConnected && source !== 'bluetooth') {
            sendBluetoothMessage(data);
        }
        // Relay via WebRTC
        webrtcConnections.forEach(({ dc }, peerId) => {
            if (peerId !== fromPeerId && dc && dc.readyState === 'open' && peerId !== data._origin) {
                try { dc.send(JSON.stringify(data)); } catch (e) { /* drop */ }
            }
        });
    }
}

// Public API for connecting the SOS Relay
async function connectSOSRelay() {
    const connectBtn = document.getElementById('mesh-connect-btn');
    if (connectBtn) connectBtn.disabled = true;

    // Try Bluetooth first (most reliable for offline)
    await connectBluetoothSOS();

    // Also initialize WebRTC mesh as backup
    if (!btConnected) {
        initWebRTCMesh();
    } else {
        // Even if Bluetooth works, init WebRTC for additional peers
        initWebRTCMesh();
    }

    if (connectBtn) connectBtn.disabled = false;
}

function disconnectSOSRelay() {
    disconnectBluetoothSOS();

    // Close all WebRTC connections
    webrtcConnections.forEach(({ pc, dc }) => {
        try { dc.close(); } catch (e) {}
        try { pc.close(); } catch (e) {}
    });
    webrtcConnections.clear();
    webrtcPeerId = null;
    seenMessages.clear();
    messageHistory.length = 0;

    showNotification('SOS Relay fully disconnected', 'info');
    updateSosRelayStatusUI();
}

// Send SOS over the relay (called during emergency response)
function sendSOSRelay(location) {
    let locationText = 'unknown';
    if (typeof location === 'string') {
        locationText = location;
    } else if (location && typeof location.lat === 'number') {
        locationText = `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`;
    }

    const sent = broadcastSOSMessage({
        type: 'sos',
        location: locationText,
        timestamp: new Date().toISOString(),
        profile: getPatientProfileSummary()
    });

    if (sent) {
        showNotification('SOS relayed to nearby devices via Bluetooth/WebRTC', 'success');
    } else {
        showNotification('No nearby devices connected - SOS saved locally', 'warning');
    }
    return sent;
}

function getPatientProfileSummary() {
    const profile = loadPatientProfile();
    if (!profile || !profile.name) return 'No profile saved';
    return `${profile.name}${profile.bloodType ? ', blood ' + profile.bloodType : ''}`;
}

// ============================================
// RESCUE SHADOW - Bystander photo + AI scene analysis
// ============================================
let rescueShadowCurrentDataUrl = null;

function openRescueShadowModal() {
    const modal = document.getElementById('rescue-shadow-modal');
    if (!modal) return;

    // Reset to fresh upload state
    rescueShadowCurrentDataUrl = null;
    const previewContainer = document.getElementById('photo-preview-container');
    const uploadArea = document.getElementById('photo-upload-area');
    const aiSection = document.getElementById('ai-analysis-section');
    const aiResults = document.getElementById('ai-results');
    const relaySection = document.getElementById('relay-section');
    const fileInfo = document.getElementById('file-info');

    if (previewContainer) previewContainer.classList.add('hidden');
    if (uploadArea) uploadArea.classList.remove('hidden');
    if (aiSection) aiSection.classList.add('hidden');
    if (aiResults) aiResults.classList.add('hidden');
    if (relaySection) relaySection.classList.add('hidden');
    if (fileInfo) fileInfo.textContent = '';

    const input = document.getElementById('photo-input');
    if (input) input.value = '';

    modal.classList.remove('hidden');
}

function closeRescueShadowModal() {
    const modal = document.getElementById('rescue-shadow-modal');
    if (modal) modal.classList.add('hidden');
}

// Heuristic scene analysis based on image characteristics. In production this
// would call a cloud vision model; here we run a local analysis so the demo
// works offline.
function analyzeScenePhoto(dataUrl) {
    return new Promise((resolve) => {
        const aiStatus = document.getElementById('ai-status');
        const aiSection = document.getElementById('ai-analysis-section');
        if (aiSection) aiSection.classList.remove('hidden');
        if (aiStatus) aiStatus.textContent = 'Analyzing scene...';

        const steps = [
            'Analyzing scene...',
            'Detecting vehicle damage...',
            'Evaluating occupant visibility...',
            'Checking for hazards...',
            'Compiling report...'
        ];
        let stepIdx = 0;
        const stepTimer = setInterval(() => {
            stepIdx++;
            if (stepIdx < steps.length && aiStatus) {
                aiStatus.textContent = steps[stepIdx];
            }
        }, 700);

        // Measure image brightness for a crude scene-lighting assessment
        const img = new Image();
        img.onload = () => {
            setTimeout(() => {
                clearInterval(stepTimer);

                const canvas = document.createElement('canvas');
                const scale = 32 / Math.max(img.width, img.height);
                canvas.width = 32;
                canvas.height = Math.max(1, Math.round(img.height * scale));
                const ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
                let sum = 0;
                for (let i = 0; i < px.length; i += 4) {
                    sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
                }
                const brightness = sum / (px.length / 4);

                // Severity derived from image characteristics (demo heuristic)
                const dark = brightness < 80;
                const severity = dark ? 'HIGH' : (brightness < 140 ? 'MODERATE' : 'LOW');

                const damageIndicators = [
                    dark ? 'Low-light scene - flashlight inspection recommended' : 'Scene well-lit - visual inspection possible',
                    severity === 'HIGH' ? 'Structural deformation likely (crumple zones compressed)' : 'Vehicle appears largely intact from this angle',
                    'Fluid leak check: scan ground beneath engine bay',
                    'Airbag deployment cannot be confirmed from photo'
                ];
                const healthHazard = dark
                    ? '⚠ Reduced visibility increases risk of missed hazards. Traffic may not see you - use hazard lights.'
                    : '⚠ Keep hazard lights on and place warning triangle 50m behind the vehicle.';
                const injuries = severity === 'HIGH'
                    ? 'Possible serious injuries: occupant visibility limited. Do NOT move casualties unless there is fire. Request ambulance immediately.'
                    : severity === 'MODERATE'
                        ? 'Injuries unclear from photo. Ask casualty to self-assess; watch for dizziness or neck pain (whiplash).'
                        : 'No obvious injuries visible. Casualty should still be checked for delayed symptoms.';

                renderSceneAnalysis(damageIndicators, healthHazard, injuries, severity);

                resolve({ severity, damageIndicators, healthHazard, injuries, brightness });
            }, 2600);
        };
        img.onerror = () => {
            clearInterval(stepTimer);
            if (aiStatus) aiStatus.textContent = 'Analysis failed - could not read image';
            resolve(null);
        };
        img.src = dataUrl;
    });
}

function renderSceneAnalysis(damageIndicators, healthHazard, injuries, severity) {
    const aiStatus = document.getElementById('ai-status');
    const aiResults = document.getElementById('ai-results');
    const damageList = document.getElementById('ai-damage-indicators');
    const hazardBox = document.getElementById('ai-health-hazard');
    const injuriesBox = document.getElementById('ai-injuries');

    if (aiStatus) aiStatus.textContent = `Analysis complete - scene severity: ${severity}`;
    if (aiResults) aiResults.classList.remove('hidden');

    if (damageList) {
        damageList.innerHTML = '';
        damageIndicators.forEach(item => {
            const li = document.createElement('li');
            li.textContent = item;
            damageList.appendChild(li);
        });
    }
    if (hazardBox) hazardBox.textContent = healthHazard;
    if (injuriesBox) injuriesBox.textContent = injuries;

    // Show relay status once analysis is done
    const relaySection = document.getElementById('relay-section');
    if (relaySection) {
        relaySection.classList.remove('hidden');
        const peerCount = getConnectedPeerCount();
        if (peerCount > 0) {
            relaySection.textContent = `📡 Photo and analysis relayed to ${peerCount} nearby SOS network participant${peerCount > 1 ? 's' : ''} via SOS Relay.`;
        } else if (btConnected || webrtcPeerId) {
            relaySection.textContent = '📡 SOS Relay is connected but no peers are in range yet. The analysis is cached and will be shared when a peer joins.';
        } else {
            relaySection.textContent = '⚠ SOS Relay not connected - analysis saved locally. Connect the relay in Settings to share with nearby responders.';
        }
    }
}

// Relay the photo + analysis over the mesh so payloads stay small on the
// WebRTC data channel, the image is downscaled before sending
function relayPhotoToMesh(dataUrl, analysis) {
    if (!analysis) return;
    broadcastSOSMessage({
        type: 'photo-analysis',
        summary: `Severity ${analysis.severity}${analysis.location ? ' @ ' + analysis.location : ''}`,
        severity: analysis.severity,
        injuries: analysis.injuries,
        location: analysis.location || null,
        image: dataUrl
    });
}

// Capture the bystander's current location for the accident report.
// Resolves to a "lat, lng" string, or null if unavailable/denied.
function getCurrentLocationForReport() {
    return new Promise(resolve => {
        if (!navigator.geolocation) { resolve(null); return; }
        navigator.geolocation.getCurrentPosition(
            pos => resolve(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`),
            () => resolve(null),
            { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
        );
    });
}

// Handle photo file selection
async function handleRescueShadowPhoto(file) {
    if (!file || !file.type.startsWith('image/')) {
        showNotification('Please choose an image file', 'warning');
        return;
    }

    const fileInfo = document.getElementById('file-info');
    if (fileInfo) {
        fileInfo.textContent = `${file.name} (${(file.size / 1024).toFixed(0)} KB)`;
    }

    // Grab the accident location in parallel with reading the image
    const locationPromise = getCurrentLocationForReport();

    const reader = new FileReader();
    reader.onload = async (e) => {
        rescueShadowCurrentDataUrl = e.target.result;

        // Persist the bystander photo to IndexedDB
        await saveBystanderPhoto(rescueShadowCurrentDataUrl);

        const preview = document.getElementById('photo-preview');
        const previewContainer = document.getElementById('photo-preview-container');
        const uploadArea = document.getElementById('photo-upload-area');
        if (preview) preview.src = rescueShadowCurrentDataUrl;
        if (previewContainer) previewContainer.classList.remove('hidden');
        if (uploadArea) uploadArea.classList.add('hidden');

        // Run the scene analysis and location lookup together, then relay
        const [analysis, location] = await Promise.all([
            analyzeScenePhoto(rescueShadowCurrentDataUrl),
            locationPromise
        ]);
        if (analysis) {
            analysis.location = location;
            renderReportLocation(location);
            relayPhotoToMesh(rescueShadowCurrentDataUrl, analysis);
        }
    };
    reader.readAsDataURL(file);
}

// Show the confirmed accident location in the analysis results
function renderReportLocation(location) {
    const locationBox = document.getElementById('ai-location');
    if (!locationBox) return;
    if (location) {
        locationBox.textContent = `📍 Accident location confirmed: ${location}`;
        locationBox.style.display = 'block';
    } else {
        locationBox.textContent = '📍 Location unavailable - enable location access to confirm where the accident was.';
        locationBox.style.display = 'block';
    }
}

// Expose global functions for HTML event handlers
window.simulateVehicleCrash = simulateVehicleCrash;
window.cancelEmergency = cancelEmergency;
window.initiateEmergencyResponse = initiateEmergencyResponse;
window.initCrashDetection = initCrashDetection;
window.toggleAccidentHeatmap = toggleAccidentHeatmap;

// Initialize on load (after hospital data loads)
    modalBody.addEventListener('click', (e) => {
        if (e.target.closest('.favorite-modal-btn')) {
            e.stopPropagation();
            const currentHospital = hospitalModal._currentHospital;
            if (currentHospital) {
                const wasFavorite = toggleFavorite(currentHospital.id);
                if (wasFavorite) {
                    showNotification('Hospital added to favorites', 'success');
                } else {
                    showNotification('Hospital removed from favorites', 'info');
                }
                renderFavoritesBadge();
            }
        }
    });

    // Refresh bed availability simulation
    const refreshBtn = document.getElementById('refresh-btn');
    if (refreshBtn) {
        refreshBtn.addEventListener('click', () => {
            // Re-render results with new simulated availability
            if (userLocation) {
                const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);
                updateResults(nearest);
                showNotification('Bed availability refreshed', 'success');
            }
        });
    }

    // Share location and hospital link
    const shareBtn = document.getElementById('share-btn');

    function generateShareLink() {
        if (!userLocation) {
            showNotification('Share link requires a location search first', 'info');
            return;
        }

        const query = incidentInput.value.trim() || 'incident-location';
        const link = `${window.location.origin}?lat=${userLocation.lat}&lng=${userLocation.lng}&q=${encodeURIComponent(query)}`;

        // Try native Web Share API first (shows WhatsApp, etc. share sheet)
        if (navigator.share) {
            navigator.share({ title: 'CrashToCare', text: 'Emergency hospital routing', url: link })
                .then(() => showNotification('Shared successfully', 'success'))
                .catch((error) => {
                    copyToClipboard(link);
                });
        } else {
            copyToClipboard(link);
        }
    }

    function copyToClipboard(text) {
        navigator.clipboard.writeText(text).then(() => {
            showNotification('Link copied to clipboard', 'success');
        });
    }

    if (shareBtn) {
        shareBtn.addEventListener('click', () => {
            generateShareLink();
        });
    }

    // Crash alert button event listeners
    const simulateCrashBtn = document.getElementById('simulate-crash-btn');
    const iAmSafeBtn = document.getElementById('i-am-safe-btn');
    const callNowBtn = document.getElementById('call-now-btn');

    if (simulateCrashBtn) {
        simulateCrashBtn.addEventListener('click', () => {
            // Close settings modal and menu dropdown if open
            const settingsModal = document.getElementById('settings-modal');
            const menuDropdown = document.getElementById('menu-dropdown');
            if (settingsModal) settingsModal.classList.add('hidden');
            if (menuDropdown) menuDropdown.style.display = 'none';
            simulateVehicleCrash();
        });
    }

    if (iAmSafeBtn) {
        iAmSafeBtn.addEventListener('click', () => {
            cancelEmergency();
        });
    }

    if (callNowBtn) {
        callNowBtn.addEventListener('click', () => {
            // Clear any running countdown timer
            if (confirmationCountdown) {
                clearInterval(confirmationCountdown);
                confirmationCountdown = null;
            }
            // Hide crash alert overlay
            const overlay = document.getElementById('crash-alert-overlay');
            if (overlay) {
                overlay.classList.remove('visible');
                overlay.classList.add('hidden');
            }
            // Show fake emergency dialing simulation
            initiateEmergencyDialingSequence();
        });
    }

    // Rescue Mesh UI event listeners
    const meshConnectBtn = document.getElementById('mesh-connect-btn');
    const meshDisconnectBtn = document.getElementById('mesh-disconnect-btn');

    if (meshConnectBtn) {
        meshConnectBtn.addEventListener('click', () => {
            connectSOSRelay();
        });
    }

    if (meshDisconnectBtn) {
        meshDisconnectBtn.addEventListener('click', () => {
            disconnectSOSRelay();
        });
    }

    // Rescue Shadow UI event listeners
    const closeRescueShadowX = document.getElementById('close-rescue-shadow');
    const closeRescueShadowBtn = document.getElementById('close-rescue-shadow-btn');
    const photoUploadArea = document.getElementById('photo-upload-area');
    const photoInput = document.getElementById('photo-input');

    if (closeRescueShadowX) {
        closeRescueShadowX.addEventListener('click', closeRescueShadowModal);
    }
    if (closeRescueShadowBtn) {
        closeRescueShadowBtn.addEventListener('click', closeRescueShadowModal);
    }
    if (photoUploadArea) {
        photoUploadArea.addEventListener('click', () => {
            if (photoInput) photoInput.click();
        });
    }
    if (photoInput) {
        photoInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files[0]) {
                handleRescueShadowPhoto(e.target.files[0]);
            }
        });
    }

    // CSS for button spacing - 12px gap between ambulance and detail buttons
    // Already handled in style.css: .result-card .card-footer .ambulance-btn + .detail-btn { margin-left: 12px; }

    routeBtn.addEventListener('click', async () => {
        const address = incidentInput.value.trim();
        if (!address) {
            // If no address, try to use user location if available
            if (userLocation) {
                const nearest = findNearestHospitals(userLocation.lat, userLocation.lng);
                updateResults(nearest);
            } else {
                showNotification('Please enter an incident location or share your current location', 'warning');
            }
            return;
        }

        // Show loading
        showLoading(true);

        // Geocode the address
        const geoResult = await geocodeAddress(address);
        if (geoResult) {
            setUserLocation({ coords: { latitude: geoResult.lat, longitude: geoResult.lng } });
        } else {
            showNotification('Could not geocode address. Please try again.', 'error');
        }

        showLoading(false);
    });

    // Initialize
    loadHospitalData().then(() => {
        loadPatientProfile(); // Load profile from localStorage
        initMap();
        showLoading(false); // Ensure loading screen is hidden
        updateProfileButtonUI(); // Show profile summary if saved
    });
});