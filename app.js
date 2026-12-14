document.addEventListener('DOMContentLoaded', async function() {
    // App state
    let hospitalData = window.hospitalsData || [];
    let userLocation = null;
    let selectedCondition = 'trauma';
    let icuOnly = false;
    let selectedTraumaLevel = null;
    let selectedSpecialty = null;
    let activeCompareCard = null;
    let comparisonPanel = null;
    let comparisonCloseBtn = null;
    let map;
    let hospitalMarkers = [];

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

    // Load hospital data from JSON
    async function loadHospitalData() {
        try {
            const response = await fetch('data/hospitals.json');
            if (!response.ok) throw new Error('HTTP error ' + response.status);
            const data = await response.json();
            hospitalData = data.hospitals || [];
        } catch (error) {
            console.error('Failed to load hospitals.json:', error);
            hospitalData = window.hospitalsData || [];
        }
    }

    // Initialize Leaflet map (centered on India)
    function initMap() {
        map = L.map('map').setView([22.0, 79.0], 5);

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
                map.fitBounds(bounds.pad(0.5));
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

    // Close modal on outside click
    hospitalModal.addEventListener('click', (e) => {
        if (e.target === hospitalModal) {
            hospitalModal.classList.add('hidden');
        }
    });

    // Modal favorite button click handler (event delegation)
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
        const link = `http://localhost:3000/golden-hour-router?lat=${userLocation.lat}&lng=${userLocation.lng}&q=${encodeURIComponent(query)}`;

        // Try native Web Share API first (shows WhatsApp, etc. share sheet)
        if (navigator.share) {
            navigator.share({ title: 'Golden Hour Router', text: 'Emergency hospital routing', url: link })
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
        initMap();
        showLoading(false); // Ensure loading screen is hidden
    });
});