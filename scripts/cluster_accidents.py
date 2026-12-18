#!/usr/bin/env python3
"""
DBSCAN clustering for accident heatmap data.
Identifies accident clusters/hotspots from historical accident data.
"""

import json
import pandas as pd
import numpy as np
from sklearn.cluster import DBSCAN
from sklearn.preprocessing import StandardScaler
import sys
import os

def load_accident_data(csv_path):
    """Load accident data from CSV file."""
    df = pd.read_csv(csv_path)
    return df

def run_dbscan_clustering(df, eps_km=0.5, min_samples=3):
    """
    Run DBSCAN clustering on accident coordinates.

    Args:
        df: DataFrame with lat, lng columns
        eps_km: Maximum distance between samples in kilometers (converted to degrees)
        min_samples: Minimum samples in a cluster

    Returns:
        DataFrame with cluster labels added
    """
    # Convert km to degrees (rough approximation: 1 degree ≈ 111 km)
    eps_deg = eps_km / 111.0

    # Prepare coordinates for clustering
    coords = df[['lat', 'lng']].values

    # Run DBSCAN
    dbscan = DBSCAN(eps=eps_deg, min_samples=min_samples, metric='haversine')
    # Convert to radians for haversine metric
    coords_rad = np.radians(coords)
    clusters = dbscan.fit_predict(coords_rad)

    df['cluster'] = clusters

    return df

def calculate_cluster_stats(df):
    """Calculate statistics for each cluster."""
    clusters = df[df['cluster'] != -1].groupby('cluster').agg(
        center_lat=('lat', 'mean'),
        center_lng=('lng', 'mean'),
        count=('cluster', 'size'),
        severity_high=('severity', lambda x: (x == 'high').sum()),
        severity_medium=('severity', lambda x: (x == 'medium').sum()),
        severity_low=('severity', lambda x: (x == 'low').sum()),
    ).reset_index()

    # Calculate risk score based on count and severity
    clusters['risk_score'] = (
        clusters['count'] * 1.0 +
        clusters['severity_high'] * 3.0 +
        clusters['severity_medium'] * 2.0 +
        clusters['severity_low'] * 1.0
    )

    # Risk level categorization
    def get_risk_level(score):
        if score >= 15:
            return 'Critical'
        elif score >= 10:
            return 'High'
        elif score >= 5:
            return 'Medium'
        else:
            return 'Low'

    clusters['risk_level'] = clusters['risk_score'].apply(get_risk_level)

    # Calculate bounding radius for each cluster
    cluster_radii = {}
    for cluster_id in clusters['cluster']:
        cluster_points = df[df['cluster'] == cluster_id][['lat', 'lng']].values
        center = clusters[clusters['cluster'] == cluster_id][['center_lat', 'center_lng']].values[0]
        distances = np.sqrt((cluster_points[:, 0] - center[0])**2 + (cluster_points[:, 1] - center[1])**2)
        cluster_radii[cluster_id] = float(np.max(distances) * 111)  # Convert to km

    clusters['radius_km'] = clusters['cluster'].map(cluster_radii)

    return clusters

def generate_heatmap_data(df, clusters):
    """Generate heatmap data for Leaflet."""
    # Points for heatmap (with intensity based on severity)
    heat_points = []
    for _, row in df.iterrows():
        intensity = {'high': 1.0, 'medium': 0.6, 'low': 0.3}[row['severity']]
        heat_points.append([float(row['lat']), float(row['lng']), intensity])

    # Cluster circles for visualization
    cluster_circles = []
    for _, row in clusters.iterrows():
        cluster_circles.append({
            'center': [float(row['center_lat']), float(row['center_lng'])],
            'radius': float(row['radius_km']) * 1000,  # Convert to meters for Leaflet
            'count': int(row['count']),
            'risk_score': float(row['risk_score']),
            'risk_level': row['risk_level'],
            'severity_breakdown': {
                'high': int(row['severity_high']),
                'medium': int(row['severity_medium']),
                'low': int(row['severity_low'])
            }
        })

    return {
        'heat_points': heat_points,
        'clusters': cluster_circles,
        'total_accidents': len(df),
        'clustered_accidents': int((df['cluster'] != -1).sum()),
        'noise_points': int((df['cluster'] == -1).sum())
    }

def main():
    csv_path = 'data/accident_data.csv'
    output_path = 'data/accident_clusters.json'

    if not os.path.exists(csv_path):
        print(f"Error: {csv_path} not found")
        sys.exit(1)

    print("Loading accident data...")
    df = load_accident_data(csv_path)
    print(f"Loaded {len(df)} accident records")

    print("Running DBSCAN clustering...")
    df = run_dbscan_clustering(df, eps_km=1.0, min_samples=2)

    print("Calculating cluster statistics...")
    clusters = calculate_cluster_stats(df)
    print(f"Found {len(clusters)} clusters")

    print("Generating heatmap data...")
    heatmap_data = generate_heatmap_data(df, clusters)

    print("Saving results...")
    with open(output_path, 'w') as f:
        json.dump(heatmap_data, f, indent=2)

    print(f"Results saved to {output_path}")
    print(f"Total accidents: {heatmap_data['total_accidents']}")
    print(f"Clustered: {heatmap_data['clustered_accidents']}")
    print(f"Noise points: {heatmap_data['noise_points']}")
    print(f"Clusters found: {len(heatmap_data['clusters'])}")

    for cluster in heatmap_data['clusters']:
        radius_km = cluster['radius'] / 1000  # Convert meters back to km
        print(f"  Cluster at ({cluster['center'][0]:.4f}, {cluster['center'][1]:.4f}): "
              f"{cluster['count']} accidents, Risk: {cluster['risk_level']} "
              f"(score: {cluster['risk_score']:.1f}), Radius: {radius_km:.2f} km")

if __name__ == '__main__':
    main()