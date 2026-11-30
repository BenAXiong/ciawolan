"""Height grid for the Ciowayan plot planner (simulator/src/plot/terrain.json).

Source: AWS Terrain Tiles (terrarium PNG, z15; in Taiwan mostly SRTM / ~30 m).
It is a surface model: tree canopy is partly included, so treat it as the
general lie of the land, not survey levels.
Usage: python3 scripts/plot_terrain.py
"""
import io, json, math, urllib.request
import numpy as np
from PIL import Image

W, E, S, N = 121.2060, 121.2225, 22.8818, 22.8936  # context parcels + margin
Z = 15
STEP = 10.0  # grid spacing, metres

def tile_xy(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y

x0, y0 = tile_xy(W, N, Z); x1, y1 = tile_xy(E, S, Z)
tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
for tx in range(tx0, tx1 + 1):
    for ty in range(ty0, ty1 + 1):
        url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png"
        img = np.asarray(Image.open(io.BytesIO(urllib.request.urlopen(url, timeout=30).read())).convert("RGB"), dtype=float)
        h = img[..., 0] * 256 + img[..., 1] + img[..., 2] / 256 - 32768
        mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = h

lat0 = (S + N) / 2
mx = 111320 * math.cos(math.radians(lat0)); my = 110574
nx = int((E - W) * mx / STEP) + 1; ny = int((N - S) * my / STEP) + 1
rows = []
for j in range(ny):  # j = 0 is the south edge
    lat = S + j * STEP / my
    row = []
    for i in range(nx):
        lon = W + i * STEP / mx
        px, py = tile_xy(lon, lat, Z)
        fx, fy = (px - tx0) * 256 - 0.5, (py - ty0) * 256 - 0.5
        ix, iy = int(math.floor(fx)), int(math.floor(fy)); ax, ay = fx - ix, fy - iy
        v = (mosaic[iy, ix] * (1 - ax) * (1 - ay) + mosaic[iy, ix + 1] * ax * (1 - ay)
             + mosaic[iy + 1, ix] * (1 - ax) * ay + mosaic[iy + 1, ix + 1] * ax * ay)
        row.append(round(v * 10))  # decimetres
    rows.append(row)
out = {
    "source": "AWS Terrain Tiles (terrarium z15, mostly SRTM ~30 m); surface model, includes some tree canopy",
    "west": W, "south": S, "lat0": lat0, "step_m": STEP, "nx": nx, "ny": ny,
    "m_per_deg_lon": mx, "m_per_deg_lat": my, "unit": "dm",
    "h": [v for r in rows for v in r],
}
json.dump(out, open("simulator/src/plot/terrain.json", "w"), separators=(",", ":"))
a = np.array(rows) / 10
print(nx, ny, "min", a.min(), "max", a.max())
