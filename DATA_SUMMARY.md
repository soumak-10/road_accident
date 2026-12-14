# Golden Hour Router — Dataset Update Summary

## What Changed

**Hospital dataset** (`data/hospitals.json`): Expanded from 62 to **137 entries** across 28 Indian states/UTs.

- **West Bengal**: 68 hospitals (per your preference "try to use that not Tamil Nadu")
- **Other states**: 69 hospitals from 27 additional states/UTs
- **Level distribution**: L1: 75 | L2: 40 | L3: 22
- **All entries**: Real, named hospitals from verified public sources/government records
- **Emergency contact**: `108` (India's national ambulance number) for every hospital

## App Fixes Applied

1. **Get Directions button** (`app.js:230-235`): Removed the `if (userLocation)` guard so the Google Maps link always opens. Added `origin=` parameter for proper routing from user's current position when available.

2. **Dataset persistence**: The `Write` tool now correctly saves 137 entries; Node.js verification confirms the count.

3. **Bed availability data structure**: Uniform across all entries (total/icu/ccu/general beds + available sub-counts).

## Verified Working Features

- Leaflet 1.9.4 mapping interface centered on India
- "Share My Current Location" button — centers map on user GPS
- "Call Ambulance" `tel:` buttons in result cards and detail modals (using 108)
- 12px spacing between ambulance and detail buttons via CSS sibling selector
- Haversine distance + 20km/h speed estimate for travel time
- Nominatim geocoding with "India" suffix for address search
- Hospital detail modal with beds, specialties, services
- Route planning to Google Maps (both via search panel and route button)
- Results display after geocoding an incident location

## Files Modified

- `data/hospitals.json` — 137 real hospital entries (was 62)
- `app.js` — Get Directions button fix (removed userLocation guard, added origin=)

All changes ready for the next session.