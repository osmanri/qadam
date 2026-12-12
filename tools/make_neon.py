"""Неоновый баннер бота и анимация (GIF) для картинки описания в BotFather.

Запуск:  python tools/make_neon.py
Результат:  banners/brand_ru.png, brand_kk.png (1280x640), branding/qadam-description.gif (640x360, зациклен)
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "fonts"
VIOLET, LIME, WHITE, NAVY = (139, 107, 255), (199, 244, 100), (240, 238, 255), (10, 11, 30)


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size)


def glow(layer, color, radii=(4, 12, 28), strength=1.0):
    """Неоновое свечение: размываем маску слоя несколько раз и красим в цвет."""
    out = Image.new("RGBA", layer.size, (0, 0, 0, 0))
    a = layer.getchannel("A")
    for i, r in enumerate(radii):
        blur = a.filter(ImageFilter.GaussianBlur(r))
        k = min(1.0, strength * (1.0 - i * 0.22))
        blur = blur.point(lambda v, k=k: min(255, int(v * 1.6 * k)))
        out = Image.alpha_composite(out, Image.merge("RGBA", (*[Image.new("L", layer.size, c) for c in color], blur)))
    return out


def background(w, h, t=0.0):
    img = Image.new("RGBA", (w, h), NAVY + (255,))
    px = img.load()
    for y in range(h):                       # вертикальный градиент: фиолетовый сверху, глубокий синий снизу
        k = y / h
        for x in range(0, w):
            px[x, y] = (int(14 + 14 * (1 - k)), int(12 + 8 * (1 - k)), int(38 + 34 * (1 - k)), 255)
    grid = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(grid)
    step = max(18, w // 40)
    for x in range(0, w, step):              # тонкая неоновая сетка (на отдельном слое, чтобы была полупрозрачной)
        d.line([(x, 0), (x, h)], fill=(120, 100, 255, 26), width=1)
    for y in range(0, h, step):
        d.line([(0, y), (w, y)], fill=(120, 100, 255, 26), width=1)
    img = Image.alpha_composite(img, grid)
    halo = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse((-w * .15, -h * .5, w * .55, h * .7), fill=VIOLET + (70,))
    hd.ellipse((w * .55, h * .35, w * 1.15, h * 1.4), fill=LIME + (34,))
    return Image.alpha_composite(img, halo.filter(ImageFilter.GaussianBlur(w // 8)))


def neon_q(size, pulse=1.0, ss=2):
    """Буква Q со ступенькой-хвостом в неоне. Рисуем в удвоенном размере и уменьшаем."""
    S = size * ss
    k = S / 512
    core_ring = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(core_ring)
    cx = cy = 232 * k
    r = 112 * k
    d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=WHITE + (255,), width=int(24 * k))
    tail = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    td = ImageDraw.Draw(tail)
    pts = [(266 * k, 266 * k), (334 * k, 266 * k), (334 * k, 334 * k), (404 * k, 334 * k)]
    wd = int(20 * k)
    td.line(pts, fill=(235, 255, 160, 255), width=wd, joint="curve")
    for x, y in pts:
        td.ellipse((x - wd / 2, y - wd / 2, x + wd / 2, y + wd / 2), fill=(235, 255, 160, 255))
    ring = Image.alpha_composite(glow(core_ring, VIOLET, (6 * k, 16 * k, 36 * k), pulse), core_ring)
    tl = Image.alpha_composite(glow(tail, LIME, (5 * k, 13 * k, 30 * k), pulse), tail)
    return Image.alpha_composite(ring, tl).resize((size, size), Image.LANCZOS)


def neon_text(img, xy, text, fnt, color, core=WHITE, pulse=1.0, radii=(3, 9, 22)):
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).text(xy, text, font=fnt, fill=core + (255,))
    img.alpha_composite(glow(layer, color, radii, pulse))
    img.alpha_composite(layer)


def neon_frame(img, inset, radius, color=VIOLET, width=3, pulse=1.0):
    w, h = img.size
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle((inset, inset, w - inset, h - inset), radius, outline=color + (255,), width=width)
    img.alpha_composite(glow(layer, color, (3, 9, 20), pulse * 0.9))
    img.alpha_composite(layer)


def chip(img, x, y, text, fnt, color, pulse=1.0):
    d = ImageDraw.Draw(img)
    tw = d.textlength(text, font=fnt)
    pad = int(fnt.size * .55)
    box = (x, y, x + tw + 2 * pad, y + fnt.size + pad)
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ImageDraw.Draw(layer).rounded_rectangle(box, (fnt.size + pad) // 2, outline=color + (255,), width=2)
    img.alpha_composite(glow(layer, color, (2, 6, 14), pulse * .8))
    img.alpha_composite(layer)
    ImageDraw.Draw(img).text((x + pad, y + pad * .42), text, font=fnt, fill=WHITE + (255,))
    return box[2]


def sparkles(img, seed, t=0.0, n=26):
    rnd = random.Random(seed)
    w, h = img.size
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for _ in range(n):
        x, y, ph, big = rnd.random() * w, rnd.random() * h, rnd.random(), rnd.random() < .25
        a = 0.5 + 0.5 * math.sin(2 * math.pi * (t + ph))
        r = (3 if big else 2) * w / 1280 * 1.6
        c = (LIME if big else (190, 175, 255))
        d.ellipse((x - r, y - r, x + r, y + r), fill=c + (int(60 + 180 * a),))
    img.alpha_composite(layer.filter(ImageFilter.GaussianBlur(.6)))


def banner(lang, subtitle):
    W, H = 1280, 640
    img = background(W, H)
    sparkles(img, 7, 0.3, 40)
    neon_frame(img, 26, 40)
    q = neon_q(400)
    img.alpha_composite(q, (W - 96 - 400 - 10, (H - 400) // 2))
    neon_text(img, (96, 150), "Qadam", font("Manrope-Bold.ttf", 150), VIOLET)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((100, 330, 100 + 150, 337), 4, fill=LIME + (255,))
    img.alpha_composite(glow(Image.new("RGBA", img.size, (0, 0, 0, 0)), LIME, (1,), 0))
    for i, line in enumerate(subtitle):
        d.text((100, 366 + i * 48), line, font=font("Inter-SemiBold.otf", 33), fill=(214, 208, 255, 255))
    x = 100
    for label in ("Python", "Scratch", "ҰБТ"):
        x = chip(img, x, 520, label, font("Inter-SemiBold.otf", 26), LIME if label == "ҰБТ" else VIOLET) + 14
    (ROOT / "banners").mkdir(exist_ok=True)
    img.convert("RGB").save(ROOT / "banners" / f"brand_{lang}.png", optimize=True)
    print("✓ баннер", lang)


def gif():
    W, H, N = 640, 360, 30
    base = background(W, H)
    frames = []
    for i in range(N):
        t = i / N
        pulse = 0.78 + 0.22 * math.sin(2 * math.pi * t)
        img = base.copy()
        sparkles(img, 11, t, 34)
        neon_frame(img, 14, 26, pulse=pulse)
        q = neon_q(240, pulse)
        img.alpha_composite(q, (W - 44 - 240, (H - 240) // 2 + int(4 * math.sin(2 * math.pi * t))))
        neon_text(img, (48, 74), "Qadam", font("Manrope-Bold.ttf", 78), VIOLET, pulse=pulse)
        d = ImageDraw.Draw(img)
        d.rounded_rectangle((50, 178, 130, 182), 2, fill=LIME + (255,))
        d.text((50, 198), "Информатика 1–11 · ҰБТ", font=font("Inter-SemiBold.otf", 21), fill=(214, 208, 255, 255))
        d.text((50, 232), "Информатика 1–11 сынып · ҰБТ", font=font("Inter-SemiBold.otf", 17), fill=(160, 150, 215, 255))
        y = int((t * 1.3 - .15) * H)               # бегущая «сканирующая» полоса
        band = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ImageDraw.Draw(band).rectangle((0, y, W, y + 26), fill=(160, 140, 255, 22))
        img.alpha_composite(band)
        cx = 50
        for lab in ("Python", "Scratch", "ҰБТ"):
            cx = chip(img, cx, 284, lab, font("Inter-SemiBold.otf", 16), LIME if lab == "ҰБТ" else VIOLET, pulse) + 9
        frames.append(img.convert("RGB").quantize(colors=128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE))
    out = ROOT / "branding" / "qadam-description.gif"
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=70, loop=0, optimize=True, disposal=1)
    print("✓ gif", out.stat().st_size // 1024, "КБ,", N, "кадров")


if __name__ == "__main__":
    banner("ru", ["Информатика и программирование", "для 1–11 классов и ҰБТ"])
    banner("kk", ["1–11 сыныптарға арналған", "информатика және бағдарламалау, ҰБТ"])
    gif()
