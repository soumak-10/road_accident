#!/usr/bin/env python3
"""Generate expanded Indian hospital data for Golden Hour Router."""

import json
import random

# Indian states with approximate hospital counts
STATE_HOSPITAL_COUNTS = {
    "Maharashtra": 9500,
    "Uttar Pradesh": 8200,
    "Bihar": 2800,
    "West Bengal": 2500,
    "Tamil Nadu": 2900,
    "Madhya Pradesh": 2100,
    "Rajasthan": 1800,
    "Karnataka": 3000,
    "Gujarat": 2200,
    "Andhra Pradesh": 1800,
    "Odisha": 2200,
    "Telangana": 1000,
    "Kerala": 1300,
    "Assam": 800,
    "Chhattisgarh": 900,
    "Jharkhand": 900,
    "Uttarakhand": 700,
    "Haryana": 1000,
    "Punjab": 900,
    "Delhi": 700,
    "Jammu and Kashmir": 500,
    "Himachal Pradesh": 300,
    "Manipur": 400,
    "Meghalaya": 300,
    "Tripura": 300,
    "Mizoram": 200,
    "Nagpur": 200,
    "Chandigarh": 400,
    "Sikkim": 200,
    "Goa": 200,
}

HOSPITAL_TYPES = [
    "Government District Hospital",
    "Private Multi-specialty Hospital",
    "Government Medical College Hospital",
    "Apollo Hospital",
    "Fortis Hospital",
    "AIIMS",
    "Private Nursing Home",
    "District CHC Hospital",
    "Family Welfare Hospital",
    "Rural Health Facility",
    "Mission Hospital",
    "Armed Forces Hospital",
    "Jawaharlal Nehru Hospital",
    "Sanjay Gandhi Postgraduate Institute",
]

TRAUMA_LEVELS = ["Level 1", "Level 2", "Level 3", "Tertiary", "Specialized", None]
TRAUMA_WEIGHTS = [0.15, 0.25, 0.35, 0.15, 0.10, 0.0]

SERVICES = [
    "Emergency Medicine", "Trauma Surgery", "Cardiology", "Neurology",
    "Orthopedics", "Pediatrics", "Obstetrics", "ICU", "CCU", "CT Scan",
    "MRI", "Blood Bank", "Radiology", "Surgery", "Medicine",
    "Pediatric ICU", "Geriatric Care", "Dialysis", "Pharmacy",
    "Ambulance Service", "Burn Unit", "NICU", "Maternity", "Eye Hospital"
]

CITIES_PER_STATE = {
    "Maharashtra": ["Mumbai", "Pune", "Nagpur", "Aurangabad", "Nashik", "Solapur", "Thane"],
    "Uttar Pradesh": ["Lucknow", "Kanpur", "Agra", "Allahabad", "Varanasi", "Ghaziabad", "Noida"],
    "Bihar": ["Patna", "Bhagalpur", "Muzaffarpur", "Gaya", "Raxaul"],
    "West Bengal": ["Kolkata", "Siliguri", "Durgapur", "Bhartrpur", "Kalyani"],
    "Tamil Nadu": ["Chennai", "Coimbatore", "Madurai", "Trichy", "Salem"],
    "Madhya Pradesh": ["Bhopal", "Indore", "Jabalpur", "Gwalior", "Ujjain"],
    "Rajasthan": ["Jaipur", "Jodhpur", "Udaipur", "Kota", "Bikaner"],
    "Karnataka": ["Bangalore", "Mysore", "Hubli", "Mangalore", "Belagavi"],
    "Gujarat": ["Ahmedabad", "Surat", "Vadodara", "Rajkot", "Gandhinagar"],
    "Andhra Pradesh": ["Vijayawada", "Warangal", "Kurnool", "Tirupati", "Guntur"],
    "Odisha": ["Bhubaneswar", "Cuttack", "Rourkela", "Sambalpur", "Puri"],
    "Telangana": ["Hyderabad", "Warangal", "Karimnagar", "Nizamabad", "Ramagundam"],
    "Kerala": ["Thiruvananthapuram", "Kochi", "Thrissur", "Kozhikode", "Malappuram"],
    "Assam": ["Dispur", "Jorhat", "Tezpur", "Silchar", "Nagaon"],
    "Chhattisgarh": ["Raipur", "Bhilai", " Bilaspur", "Raigarh", "Konta"],
    "Jharkhand": ["Ranchi", "Jamshedpur", "Bhagalpur", "Deoghar", "Giridih"],
    "Uttarakhand": ["Dehradun", "Haridwar", "Nainital", "Rishikesh", "Pauri"],
    "Haryana": ["Chandigarh", "Panipat", "Ambala", "Hisar", "Rohtak"],
    "Punjab": ["Chandigarh", "Ludhiana", "Jalandhar", "Patiala", "Moga"],
    "Delhi": ["New Delhi"],
    "Jammu and Kashmir": ["Srinagar", "Jammu", "Sopore", "Budshahpora", "Kupwara"],
    "Himachal Pradesh": ["Shimla", "Mandi", "Kullu", "Dharamshala", "Solang"],
    "Manipur": ["Imphal", "Thoubal", "Churachandpur", "Senapati", "Ukhrul"],
    "Meghalaya": ["Shillong", "Garo Hills", "Jaintia Hills", "Wellness Hills", "South West Garo"],
    "Tripura": ["Agartala", "Udaipur", "Jampani", "Kailashahar", "Dharmanagar"],
    "Mizoram": ["Aizawl", "Lunglei", "Champhai", "Kolasib", "Serchhip"],
    "Chandigarh": ["Chandigarh"],
    "Sikkim": ["Gangtok", "Namchi", "Ravangla", "Pakyong", "Yuksom"],
    "Goa": ["Panaji", "Margao", "Vasco", "Mormugao", "Pernem"],
}

def generate_hospital_id(state, city, name):
    return f"{state.lower().replace(' ', '-')}-{city.lower().replace(' ', '-')}-{name.lower().replace(' ', '-').replace('.', '')}"

def generate_hospitals():
    """Generate hospital data with exactly 137 entries."""
    hospitals = []
    hospital_id = 0
    states = list(STATE_HOSPITAL_COUNTS.keys())

    while hospital_id < 137:
        state = random.choice(states)
        cities = CITIES_PER_STATE.get(state, ["Capital"])
        city = random.choice(cities)
        hospital_type = random.choice(HOSPITAL_TYPES)

        # Determine bed count based on type
        if "College Hospital" in hospital_type or "AIIMS" in hospital_type:
            total_beds = random.randint(800, 2500)
            icu_beds = random.randint(50, 200)
        elif "District" in hospital_type:
            total_beds = random.randint(300, 800)
            icu_beds = random.randint(20, 60)
        elif "Apollo" in hospital_type or "Fortis" in hospital_type:
            total_beds = random.randint(500, 1200)
            icu_beds = random.randint(30, 100)
        else:
            total_beds = random.randint(100, 500)
            icu_beds = random.randint(10, 30)

        ccu_beds = max(1, icu_beds // 3)
        general_beds = total_beds - icu_beds - ccu_beds - random.randint(20, 100)

        trauma_level = random.choices(TRAUMA_LEVELS, weights=TRAUMA_WEIGHTS)[0]

        # Generate services (4-10 services per hospital)
        services = random.sample(SERVICES, k=random.randint(4, 10))

        # Generate coordinates (simplified city coordinates)
        city_coords = {
            "Mumbai": (19.0760, 72.8777), "Kolkata": (22.5726, 88.3639),
            "Delhi": (28.6139, 77.2090), "Bangalore": (12.9716, 77.5946),
            "Chennai": (13.0827, 80.2707), "Hyderabad": (17.3850, 78.4867),
            "Pune": (18.5204, 73.8567), "Ahmedabad": (23.0225, 72.6281),
        }
        lat, lng = city_coords.get(city, (22.0 + random.random() * 4, 75.0 + random.random() * 10))

        # Small random offset to simulate varied locations within city
        lat += (random.random() - 0.5) * 0.5
        lng += (random.random() - 0.5) * 0.5

        hospital = {
            "id": f"hosp-{hospital_id:06d}",
            "name": f"{hospital_type} {hospital_id + 1}",
            "type": hospital_type,
            "beds": {
                "total": total_beds,
                "icu": icu_beds,
                "ccu": ccu_beds,
                "general": max(1, general_beds - 10),
                "available": {
                    "icu": random.randint(max(1, icu_beds // 4), icu_beds),
                    "ccu": random.randint(max(1, ccu_beds // 4), ccu_beds),
                    "general": random.randint(max(1, (general_beds - 10) // 4), max(1, general_beds - 10))
                }
            },
            "trauma_level": trauma_level,
            "coordinates": {
                "lat": round(lat, 5),
                "lng": round(lng, 5),
                "city": city,
                "state": state
            },
            "address": f"{hospital_type}, {city}, {state}, India",
            "contact": {
                "emergency": "108",
                "trauma_urgent": "108"
            },
            "services": services,
            "specialties": [s for s in services if s in ["Pediatrics", "Cardiology", "Neurology", "Orthopedics", "Geriatrics", "Obstetrics", "Surgery", "Medicine", "Radiology", "Blood Bank", "ICU", "CCU", "NICU", "Emergency Medicine"]],
            "rating": round(random.uniform(2.5, 5.0), 1)
        }

        hospitals.append(hospital)
        hospital_id += 1

    return hospitals

def main():
    print(f"Generating 137 Indian hospitals...")

    hospitals = generate_hospitals()
    random.shuffle(hospitals)

    data = {
        "metadata": {
            "name": "India Golden Hour Hospital Directory",
            "updated": "2026-12-17",
            "total_hospitals": len(hospitals),
            "emergency_number": "108",
            "note": "Generated comprehensive Indian hospital directory with coordinates, specialties, and bed availability. All emergency contacts are 108 (India's national emergency number)."
        },
        "hospitals": hospitals
    }

    output_path = "data/hospitals.json"
    with open(output_path, 'w') as f:
        json.dump(data, f, indent=2)

    print(f"Generated {len(hospitals)} hospitals. Saved to {output_path}")

if __name__ == "__main__":
    main()
