"""
Membersihkan tile XYZ yang punya latar putih:
  - tile yang putih seluruhnya  -> dihapus
  - tile sebagian putih (tepi)  -> piksel putih dijadikan transparan

Pemakaian:
    pip install pillow
    python bersihkan_tile.py public/data/tiles            # uji coba (tidak mengubah apa pun)
    python bersihkan_tile.py public/data/tiles --terapkan # benar-benar mengubah file

PENTING: backup folder tile dulu sebelum memakai --terapkan.
"""
import argparse
import os
from PIL import Image, ImageChops

parser = argparse.ArgumentParser()
parser.add_argument("folder", help="Folder tile, mis. public/data/tiles")
parser.add_argument("--ambang", type=int, default=250,
                    help="Piksel dengan R,G,B semuanya >= ambang dianggap putih (default 250)")
parser.add_argument("--terapkan", action="store_true",
                    help="Tanpa opsi ini script hanya menghitung (dry-run)")
args = parser.parse_args()

if not os.path.isdir(args.folder):
    raise SystemExit(f"Folder tidak ditemukan: {os.path.abspath(args.folder)}\n"
                     "Periksa path-nya, lalu jalankan lagi dari folder repo.")

dihapus = diubah = utuh = 0
ekstensi = {}

for root, _, files in os.walk(args.folder):
    for nama in files:
        ext = os.path.splitext(nama)[1].lower() or "(tanpa ekstensi)"
        ekstensi[ext] = ekstensi.get(ext, 0) + 1
        if ext != ".png":
            continue
        path = os.path.join(root, nama)
        im = Image.open(path).convert("RGBA")
        r, g, b, a = im.split()

        # nilai terendah dari R,G,B per piksel; putih kalau semuanya >= ambang
        terendah = ImageChops.darker(ImageChops.darker(r, g), b)
        bukan_putih = terendah.point(lambda v: 255 if v < args.ambang else 0)
        alpha_baru = ImageChops.multiply(a, bukan_putih)

        maks_alpha = alpha_baru.getextrema()[1]
        if maks_alpha == 0:
            dihapus += 1
            if args.terapkan:
                os.remove(path)
        elif alpha_baru.getextrema()[0] == 255:
            utuh += 1  # tidak ada piksel putih
        else:
            diubah += 1
            if args.terapkan:
                im.putalpha(alpha_baru)
                im.save(path, optimize=True)

print("File ditemukan per ekstensi:", ekstensi if ekstensi else "tidak ada file sama sekali")
print("Folder yang diperiksa:", os.path.abspath(args.folder))
mode = "DITERAPKAN" if args.terapkan else "UJI COBA (belum ada yang diubah)"
print(f"[{mode}] dihapus: {dihapus} | dijadikan transparan: {diubah} | tidak berubah: {utuh}")
