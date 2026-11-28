"""
Konversi layer GeoJSON/Shapefile dari proyeksi UTM (mis. EPSG:32749) ke WGS84 (EPSG:4326)
agar bisa dibaca Leaflet di WebGIS.

Pemakaian:
    pip install geopandas
    python konversi.py input.shp public/data/atap_bangunan.geojson
    python konversi.py input.geojson public/data/Batas_Dusun_Hargowilis.geojson --crs 32749
"""
import argparse
import geopandas as gpd

parser = argparse.ArgumentParser(description="Konversi layer ke GeoJSON WGS84")
parser.add_argument("input", help="File sumber (.shp / .geojson / .gpkg)")
parser.add_argument("output", help="File hasil (.geojson)")
parser.add_argument("--crs", default=None, help="EPSG sumber jika file tidak punya info CRS, mis. 32749")
args = parser.parse_args()

gdf = gpd.read_file(args.input)
if gdf.crs is None:
    if not args.crs:
        raise SystemExit("File tidak punya info CRS. Tambahkan --crs 32749 (atau EPSG yang sesuai).")
    gdf = gdf.set_crs(epsg=int(args.crs))

gdf = gdf.to_crs(epsg=4326)
gdf.to_file(args.output, driver="GeoJSON")
print(f"Selesai: {args.output} ({len(gdf)} fitur, EPSG:4326)")
