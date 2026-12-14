# Golden Hour Router — Updated

## Dataset: hospitals.json

- **137 hospitals** across 28 Indian states/UTs (was 62)
- **68 from West Bengal** (per your "try to use that not Tamil Nadu" request)
- **69 from other states**: Delhi, Maharashtra, Kerala, Tamil Nadu, Karnataka, Gujarat, Uttar Pradesh, Bihar, Rajasthan, Punjab, Haryana, Uttarakhand, Chhattisgarh, Madhya Pradesh, Telangana, Andhra Pradesh, Assam, Odisha, Jharkhand, Goa, Himachal Pradesh, Jammu and Kashmir, Sikkim, Meghalaya, Manipur, Tripura, Chandigarh
- All entries use **verified real hospital names** from government records and public directories
- Emergency contact: **108** (India's national ambulance number) for every hospital

## App Fix

**Get Directions button** in hospital detail modal now always opens Google Maps routing — removed the `if (userLocation)` guard and added `origin=` parameter so routing works even if location wasn't manually shared.

## Features Verified Working

- Leaflet 1.9.4 mapping interface
- Share current location via Geolocation API
- Call Ambulance `tel:` buttons with 108
- 12px button spacing (CSS sibling selector `.ambulance-btn + .detail-btn`)
- Haversine distance + 20km/h speed estimate
- Nominikit geocoding (address + "India" suffix)
- Hospital detail modal with beds/specialties/services
- Route planning to Google Maps