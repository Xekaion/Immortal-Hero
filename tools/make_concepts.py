# -*- coding: utf-8 -*-
"""불멸의 바다: 이순신 — 함선 콘셉트 이미지 생성기.

tools/concepts/ 에 1024x1024 PNG 5종을 생성한다(흰 배경, 중앙 단일 오브젝트,
측면 뷰 — 이미지->3D(TRELLIS.2) 입력 규격에 유리한 구도).
실행: C:\\repos\\Local-Forge-main\\engine\\.venv\\Scripts\\python.exe tools/make_concepts.py
"""

import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

SIZE = 1024
SS = 2  # 슈퍼샘플링 배율(안티에일리어싱)
CS = SIZE * SS
OUT_DIR = Path(__file__).resolve().parent / "concepts"
RESAMPLE = getattr(Image, "Resampling", Image).LANCZOS

JOSEON = {
    "hull": "#6f5138",
    "hull_dark": "#4a3524",
    "hull_deep": "#382a1d",
    "trim_red": "#8b2a2a",
    "wall": "#5d4430",
    "roof": "#33261a",
    "sail": "#d8c49b",
    "batten": "#6b5136",
    "mast": "#4a3628",
    "flag_blue": "#24457a",
    "outline": "#241a10",
    "iron": "#47505a",
    "paper": "#e6d9bb",
}

WAE = {
    "hull": "#c29a68",
    "hull_dark": "#96744c",
    "hull_deep": "#755938",
    "wood_black": "#2b2118",
    "wall": "#ece6d5",
    "sail": "#f0ead9",
    "seam": "#c3b593",
    "mast": "#6d5236",
    "flag_red": "#b23a26",
    "outline": "#33251a",
}


def col(cval):
    if isinstance(cval, str):
        h = cval.lstrip("#")
        return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)
    if len(cval) == 3:
        return (cval[0], cval[1], cval[2], 255)
    return tuple(cval)


def shade(cval, f):
    r, g, b, a = col(cval)
    if f <= 1.0:
        return (int(r * f), int(g * f), int(b * f), a)
    t = min(1.0, f - 1.0)
    return (
        int(r + (255 - r) * t),
        int(g + (255 - g) * t),
        int(b + (255 - b) * t),
        a,
    )


def sp(pts):
    return [(x * SS, y * SS) for (x, y) in pts]


def catmull(pts, seg=12, closed=False):
    pts = [tuple(p) for p in pts]
    n = len(pts)
    if n < 3 or seg <= 1:
        return pts
    if closed:
        ext = [pts[-1]] + pts + [pts[0], pts[1]]
    else:
        ext = [pts[0]] + pts + [pts[-1]]
    out = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for j in range(seg):
            t = j / seg
            t2 = t * t
            t3 = t2 * t
            x = 0.5 * (
                (2 * p1[0])
                + (-p0[0] + p2[0]) * t
                + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
                + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
            )
            y = 0.5 * (
                (2 * p1[1])
                + (-p0[1] + p2[1]) * t
                + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
                + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
            )
            out.append((x, y))
    if not closed:
        out.append(pts[-1])
    return out


class C:
    """1024 좌표계로 그리는 슈퍼샘플 캔버스 래퍼."""

    def __init__(self, img=None):
        self.img = img if img is not None else Image.new(
            "RGBA", (CS, CS), (255, 255, 255, 255)
        )
        self.d = ImageDraw.Draw(self.img)

    def poly(self, pts, fill=None, outline=None, width=2.5, smooth=0):
        if smooth:
            pts = catmull(pts, seg=smooth, closed=True)
        xy = sp(pts)
        if fill is not None:
            self.d.polygon(xy, fill=col(fill))
        if outline is not None:
            self.d.line(
                xy + [xy[0]],
                fill=col(outline),
                width=max(1, round(width * SS)),
                joint="curve",
            )

    def line(self, pts, fill, width=2.0, smooth=0):
        if smooth:
            pts = catmull(pts, seg=smooth, closed=False)
        self.d.line(
            sp(pts), fill=col(fill), width=max(1, round(width * SS)), joint="curve"
        )

    def rect(self, box, fill=None, outline=None, width=2.0):
        b = [box[0] * SS, box[1] * SS, box[2] * SS, box[3] * SS]
        self.d.rectangle(
            b,
            fill=col(fill) if fill is not None else None,
            outline=col(outline) if outline is not None else None,
            width=max(1, round(width * SS)),
        )

    def ellipse(self, box, fill=None, outline=None, width=2.0):
        b = [box[0] * SS, box[1] * SS, box[2] * SS, box[3] * SS]
        self.d.ellipse(
            b,
            fill=col(fill) if fill is not None else None,
            outline=col(outline) if outline is not None else None,
            width=max(1, round(width * SS)),
        )

    def masked(self, mask_pts, draw_fn, smooth=0):
        layer = Image.new("RGBA", (CS, CS), (0, 0, 0, 0))
        lc = C(layer)
        draw_fn(lc)
        mask = Image.new("L", (CS, CS), 0)
        mpts = catmull(mask_pts, seg=smooth, closed=True) if smooth else mask_pts
        ImageDraw.Draw(mask).polygon(sp(mpts), fill=255)
        layer.putalpha(ImageChops.multiply(layer.split()[3], mask))
        self.img.alpha_composite(layer)

    def save(self, name):
        OUT_DIR.mkdir(parents=True, exist_ok=True)
        out = self.img.convert("RGB").resize((SIZE, SIZE), RESAMPLE)
        p = OUT_DIR / (name + ".png")
        out.save(p, "PNG")
        return p


# ---------------------------------------------------------------- 공용 부품


def underwater(c, hull_pts, wl_y, color, smooth=8):
    def fn(lc):
        lc.rect([0, wl_y, SIZE, SIZE], fill=color)
        lc.line([(0, wl_y), (SIZE, wl_y)], shade(color, 0.75), width=2.2)

    c.masked(hull_pts, fn, smooth=smooth)


def plank_lines(c, hull_pts, y0, y1, n, color, smooth=8, dip=6):
    def fn(lc):
        for i in range(n):
            y = y0 + (y1 - y0) * i / max(1, n - 1)
            lc.line(
                [(0, y + dip), (SIZE / 2, y), (SIZE, y + dip)],
                color,
                width=1.4,
                smooth=8,
            )

    c.masked(hull_pts, fn, smooth=smooth)


def oars(c, x0, x1, n, y_port, length=105, ang=52, color="#5d4430", width=3.0):
    dx = -math.cos(math.radians(ang)) * length
    dy = math.sin(math.radians(ang)) * length
    for i in range(n):
        x = x0 + (x1 - x0) * i / max(1, n - 1)
        ex, ey = x + dx, y_port + dy
        c.line([(x, y_port), (ex, ey)], color, width=width)
        c.line([(ex, ey), (x + dx * 1.22, y_port + dy * 1.22)], color, width=width * 2.1)


def sail_korean(c, pal, mast_x, top, bot, w, bulge=12):
    n = 20
    lx = mast_x - w * 0.45
    rx = mast_x + w * 0.55
    left = [
        (lx - bulge * math.sin(math.pi * i / n), top + (bot - top) * i / n)
        for i in range(n + 1)
    ]
    right = [
        (rx + bulge * math.sin(math.pi * i / n), top + (bot - top) * i / n)
        for i in range(n + 1)
    ]
    c.poly(right + left[::-1], fill=pal["sail"], outline=pal["batten"], width=2.2)
    for k in range(1, 7):
        i = round(k * n / 7)
        c.line(
            [(left[i][0] - 6, left[i][1]), (right[i][0] + 6, right[i][1])],
            pal["batten"],
            width=2.0,
        )
    c.line([(lx - 12, top), (rx + 12, top)], pal["mast"], width=3.4)
    c.line([(lx - 7, bot), (rx + 7, bot)], pal["mast"], width=3.0)


def sail_japanese(c, pal, mast_x, top, bot, w, sag=10, seams=7):
    lx, rx = mast_x - w / 2, mast_x + w / 2
    n = 16
    bottom_edge = [
        (lx + (rx - lx) * i / n, bot + sag * math.sin(math.pi * i / n))
        for i in range(n + 1)
    ]
    pts = [(lx, top), (rx, top)] + bottom_edge[::-1]
    c.poly(pts, fill=pal["sail"], outline=pal["seam"], width=2.2)
    for k in range(1, seams):
        x = lx + (rx - lx) * k / seams
        yb = bot + sag * math.sin(math.pi * k / seams) - 4
        c.line([(x, top + 4), (x, yb)], pal["seam"], width=1.4)
    c.line([(lx - 10, top), (rx + 10, top)], pal["mast"], width=3.4)


def flag(c, x, y, w, h, color, swallow=False, direction=-1):
    n = 14
    top = [
        (x + direction * w * i / n, y + 6 * math.sin(2.2 * math.pi * i / n))
        for i in range(n + 1)
    ]
    bottom = [(px, py + h) for (px, py) in top]
    pts = list(top)
    if swallow:
        pts.append((top[-1][0] - direction * w * 0.16, y + h * 0.5))
    pts += bottom[::-1]
    c.poly(pts, fill=color, outline=shade(color, 0.62), width=1.8)


def flag_symbol(c, cx, cy, ink="#e8e2d2"):
    w = 26
    for k in range(3):
        y = cy - 10 + k * 10
        c.line([(cx - w / 2, y), (cx + w / 2, y)], ink, width=3.0)
    c.line([(cx, cy - 14), (cx, cy + 16)], ink, width=3.0)


def gun_ports(c, xs, y_fn, s=17, color="#17110b"):
    for x in xs:
        y = y_fn(x) if callable(y_fn) else y_fn
        c.rect([x - s / 2, y - s * 0.38, x + s / 2, y + s * 0.38], fill=color)


def spread(x0, x1, n):
    return [x0 + (x1 - x0) * i / max(1, n - 1) for i in range(n)]


# ---------------------------------------------------------------- 판옥선


def draw_panokseon():
    c = C()
    pal = JOSEON

    # 돛대(선체 뒤에 깔림) + 한선 사각돛 + 깃발
    c.line([(380, 512), (380, 148)], pal["mast"], width=5.0)
    c.line([(662, 512), (662, 218)], pal["mast"], width=4.0)
    sail_korean(c, pal, 380, 182, 468, 216)
    sail_korean(c, pal, 662, 248, 476, 152)
    flag(c, 380, 112, 106, 56, pal["flag_blue"], swallow=True)
    flag_symbol(c, 380 - 48, 140)
    c.line([(662, 218), (662, 186)], pal["mast"], width=2.5)
    flag(c, 662, 186, 58, 30, pal["trim_red"])

    # 선체(흘수선 아래 포함, 판옥선 평저 선형)
    hull = [
        (170, 588), (182, 640), (205, 672), (250, 692), (340, 704), (512, 710),
        (660, 704), (740, 692), (790, 668), (838, 630), (868, 588), (876, 572),
        (800, 578), (650, 585), (512, 587), (370, 585), (240, 578), (176, 570),
    ]
    c.poly(hull, fill=pal["hull"], outline=pal["outline"], width=3.0, smooth=8)
    plank_lines(c, hull, 596, 700, 8, shade(pal["hull"], 0.82))
    underwater(c, hull, 655, pal["hull_deep"])

    # 노(격군) — 선체 앞쪽에 겹쳐 보이게
    oars(c, 258, 762, 8, 640, length=115, ang=55, color=shade(pal["hull_dark"], 0.92))

    # 방패판(상장 전투 갑판 벽)
    wall = [
        (206, 512), (512, 500), (836, 512), (836, 578), (512, 590), (206, 578),
    ]
    c.poly(wall, fill=pal["wall"], outline=pal["outline"], width=2.6, smooth=6)
    c.line([(206, 512), (512, 500), (836, 512)], pal["trim_red"], width=5.0, smooth=8)

    def wall_top(x):
        u = (x - 206) / (836 - 206)
        return 512 - 12 * math.sin(math.pi * u)

    # 방패판 분할 + 문양 + 총통 포문
    for x in spread(224, 820, 15):
        c.line([(x, wall_top(x) + 8), (x, wall_top(x) + 66)], shade(pal["wall"], 0.68), width=1.6)
    for i, x in enumerate(spread(245, 800, 14)):
        if i % 2 == 0:
            y = wall_top(x) + 24
            c.poly(
                [(x, y - 7), (x + 7, y), (x, y + 7), (x - 7, y)],
                fill=pal["trim_red"],
            )
    gun_ports(c, spread(262, 782, 6), lambda x: wall_top(x) + 52, s=18)

    # 난간(방패판 위 손스침)
    for x in spread(212, 832, 22):
        c.line([(x, wall_top(x) - 12), (x, wall_top(x))], pal["roof"], width=2.0)
    c.line([(208, 500), (512, 488), (834, 500)], pal["roof"], width=3.0, smooth=8)

    # 장대(지휘 누각) — 2층 + 팔작지붕
    c.rect([448, 484, 584, 502], fill=shade(pal["wall"], 0.85), outline=pal["outline"], width=2.0)
    c.rect([462, 402, 570, 484], fill=pal["paper"], outline=pal["outline"], width=2.2)
    c.line([(462, 442), (570, 442)], pal["roof"], width=3.0)
    for px in (468, 516, 564):
        c.line([(px, 402), (px, 484)], pal["trim_red"], width=4.5)
    for x in spread(472, 560, 8):
        c.line([(x, 430), (x, 442)], pal["roof"], width=1.6)
    c.poly(
        [(436, 402), (596, 402), (566, 366), (466, 366)],
        fill=pal["roof"], outline=pal["outline"], width=2.4,
    )
    c.line([(436, 402), (426, 392)], pal["roof"], width=3.5)
    c.line([(596, 402), (606, 392)], pal["roof"], width=3.5)
    c.line([(466, 366), (566, 366)], shade(pal["roof"], 1.25), width=2.5)
    c.ellipse([511, 352, 521, 362], fill=pal["trim_red"])

    # 뱃머리 판재 + 홋줄 힌트
    c.line([(838, 630), (868, 588), (876, 572)], pal["trim_red"], width=4.0)
    c.line([(380, 148), (516, 366)], shade(pal["mast"], 1.2), width=1.4)
    c.line([(662, 218), (584, 484)], shade(pal["mast"], 1.2), width=1.4)
    return c


# ---------------------------------------------------------------- 거북선


def dome_points(cx, base_y, a, b, steps=48):
    pts = []
    for i in range(steps + 1):
        th = math.pi * i / steps
        pts.append((cx + a * math.cos(th), base_y - b * math.sin(th)))
    return pts


def hexagon(cx, cy, r):
    return [
        (cx + r * math.sin(k * math.pi / 3), cy - r * math.cos(k * math.pi / 3))
        for k in range(6)
    ]


def dome_hex_pattern(c, dome_pts, x0, x1, y_top, y_base, r=26, color="#2c2015"):
    def fn(lc):
        dx = r * math.sqrt(3)
        dy = r * 1.5
        row = 0
        y = y_top - r
        while y < y_base + r:
            off = (dx / 2) if (row % 2) else 0
            x = x0 - r + off
            while x < x1 + r:
                lc.poly(hexagon(x, y, r), outline=color, width=1.5)
                x += dx
            y += dy
            row += 1

    c.masked(dome_pts, fn)


def dome_spikes(c, cx, base_y, a, b, n=13, color="#47505a", outline="#241a10"):
    for i in range(1, n + 1):
        th = math.pi * i / (n + 1)
        px = cx + a * math.cos(th)
        py = base_y - b * math.sin(th)
        nx = math.cos(th) / a
        ny = -math.sin(th) / b
        ln = math.hypot(nx, ny)
        nx, ny = nx / ln, ny / ln
        tx, ty = -ny, nx
        c.poly(
            [
                (px + tx * 7, py + ty * 7),
                (px + nx * 24, py + ny * 24),
                (px - tx * 7, py - ty * 7),
            ],
            fill=color, outline=outline, width=1.2,
        )


def draw_geobukseon():
    c = C()
    pal = JOSEON
    cx, base, a, b = 527, 560, 265, 150

    # 꼬리(선미) — 위로 말려 올라간 거북 꼬리
    c.poly(
        [
            (262, 566), (216, 542), (192, 506), (186, 468), (204, 488),
            (226, 518), (252, 548),
        ],
        fill=pal["hull_dark"], outline=pal["outline"], width=2.6, smooth=8,
    )
    c.poly(
        [(186, 468), (172, 448), (196, 452), (204, 470)],
        fill=pal["trim_red"], outline=pal["outline"], width=1.8, smooth=6,
    )

    # 철갑 지붕(돔) + 육각 문양 + 철침
    dome = dome_points(cx, base, a, b)
    c.poly(dome, fill="#4c3a2a", outline=pal["outline"], width=3.0)
    dome_hex_pattern(c, dome, cx - a, cx + a, base - b, base, r=27)
    dome_spikes(c, cx, base, a, b, n=13, color=pal["iron"])

    # 등마루 좁은 통로 + 깃대
    c.rect([486, 396, 570, 414], fill=pal["roof"], outline=pal["outline"], width=2.0)
    c.line([(528, 396), (528, 330)], pal["mast"], width=3.0)
    flag(c, 528, 330, 66, 36, pal["flag_blue"])
    flag_symbol(c, 528 - 30, 348)

    # 용머리(뱃머리) — 몸통/목
    c.poly(
        [(786, 574), (812, 512), (852, 476), (884, 468), (874, 516), (846, 556), (818, 580)],
        fill="#5c7a52", outline=pal["outline"], width=2.6, smooth=8,
    )
    # 머리(위턱)
    c.poly(
        [(864, 480), (862, 440), (884, 424), (922, 418), (956, 428), (972, 446), (964, 462), (932, 470)],
        fill="#5c7a52", outline=pal["outline"], width=2.6, smooth=6,
    )
    # 벌린 입 속(붉은색)
    c.poly(
        [(874, 466), (956, 460), (948, 482), (894, 484)],
        fill="#6e1a1a", outline=pal["outline"], width=1.6, smooth=4,
    )
    # 아래턱
    c.poly(
        [(882, 480), (906, 494), (944, 500), (968, 488), (956, 472), (918, 476), (892, 472)],
        fill="#4c6844", outline=pal["outline"], width=2.2, smooth=6,
    )
    # 이빨
    for tx in (900, 918, 936):
        c.poly([(tx, 466), (tx + 6, 476), (tx - 6, 476)], fill="#efe7d4")
    # 눈 + 뿔 + 갈기
    c.ellipse([906, 432, 922, 448], fill="#e8c14a", outline=pal["outline"], width=1.6)
    c.ellipse([912, 437, 918, 443], fill="#17110b")
    c.line([(884, 424), (868, 398), (858, 392)], pal["trim_red"], width=4.0, smooth=6)
    c.line([(896, 420), (886, 400)], pal["trim_red"], width=3.0)
    for gy in ((862, 452), (858, 464), (856, 476)):
        c.poly(
            [(gy[0], gy[1]), (gy[0] - 16, gy[1] - 4), (gy[0] - 2, gy[1] + 8)],
            fill=pal["trim_red"],
        )

    # 선체(흘수선 아래 포함)
    hull = [
        (222, 560), (200, 600), (216, 650), (252, 684), (340, 702), (520, 708),
        (690, 700), (768, 680), (818, 646), (842, 600), (826, 560),
        (700, 570), (520, 574), (340, 570),
    ]
    c.poly(hull, fill=pal["hull"], outline=pal["outline"], width=3.0, smooth=8)
    plank_lines(c, hull, 580, 698, 8, shade(pal["hull"], 0.82))
    underwater(c, hull, 660, pal["hull_deep"])
    c.line([(232, 566), (520, 572), (832, 566)], pal["trim_red"], width=4.5, smooth=8)

    # 현측 포문(총통) + 노
    gun_ports(c, spread(300, 760, 6), 612, s=18)
    oars(c, 292, 756, 8, 644, length=108, ang=55, color=shade(pal["hull_dark"], 0.92))
    return c


# ---------------------------------------------------------------- 세키부네


def draw_sekibune():
    c = C()
    pal = WAE

    # 돛대 + 흰 사각돛(무지) + 붉은 깃발
    c.line([(505, 552), (505, 226)], pal["mast"], width=4.5)
    sail_japanese(c, pal, 505, 256, 452, 208)
    c.line([(505, 226), (505, 192)], pal["mast"], width=2.5)
    flag(c, 505, 192, 60, 34, pal["flag_red"])

    # 노보리(선미 세로 깃발) — 무지 홍색
    for bx in (300, 338):
        c.line([(bx, 612), (bx, 424)], pal["wood_black"], width=2.5)
        c.line([(bx, 428), (bx + 24, 428)], pal["wood_black"], width=2.5)
        c.rect(
            [bx + 2, 430, bx + 24, 552],
            fill=pal["flag_red"], outline=shade(pal["flag_red"], 0.68), width=1.6,
        )

    # 선체 — 날렵한 일본 선형(예리한 물살가름 이물)
    hull = [
        (258, 582), (248, 622), (270, 654), (330, 676), (480, 686), (640, 678),
        (726, 660), (790, 630), (836, 570), (846, 540),
        (800, 566), (700, 584), (520, 592), (360, 590), (272, 576),
    ]
    c.poly(hull, fill=pal["hull"], outline=pal["outline"], width=3.0, smooth=8)
    plank_lines(c, hull, 596, 676, 6, shade(pal["hull"], 0.84))
    underwater(c, hull, 640, pal["hull_deep"])
    c.line([(846, 540), (802, 616)], shade(pal["hull"], 0.7), width=2.5)

    # 타테이타(방패판) — 밝은 판 + 검은 틀
    def bw_top(x):
        u = (x - 292) / (768 - 292)
        return 546 - 10 * math.sin(math.pi * u)

    bwall = [(292, 546), (530, 536), (768, 550), (768, 586), (530, 576), (292, 580)]
    c.poly(bwall, fill=pal["wall"], outline=pal["wood_black"], width=2.4, smooth=6)
    for x in spread(310, 750, 12):
        c.line([(x, bw_top(x) + 6), (x, bw_top(x) + 36)], shade(pal["wall"], 0.72), width=1.6)
    c.line([(292, 546), (530, 536), (768, 550)], pal["wood_black"], width=3.0, smooth=8)

    # 야구라(선실) — 목조 + 격자창
    c.rect([430, 478, 566, 540], fill=shade(pal["hull"], 1.08), outline=pal["wood_black"], width=2.4)
    c.rect([420, 466, 576, 480], fill=pal["wood_black"])
    for wx in spread(446, 550, 5):
        c.line([(wx, 490), (wx, 526)], pal["wood_black"], width=1.6)
    c.line([(436, 508), (560, 508)], pal["wood_black"], width=1.6)

    # 노
    oars(c, 320, 720, 6, 632, length=88, ang=54, color="#8a6a44", width=2.4)
    return c


# ---------------------------------------------------------------- 아타케부네


def draw_atakebune():
    c = C()
    pal = WAE

    # 돛대 + 대형 흰 돛(성곽 뒤)
    c.line([(636, 560), (636, 170)], pal["mast"], width=5.0)
    sail_japanese(c, pal, 636, 198, 374, 232, sag=12, seams=8)
    c.line([(636, 170), (636, 138)], pal["mast"], width=2.5)
    flag(c, 636, 138, 72, 38, pal["flag_red"])

    # 선체 — 폭 넓은 대형 선형
    hull = [
        (210, 592), (196, 630), (222, 668), (300, 694), (500, 704), (680, 698),
        (764, 678), (820, 648), (846, 606), (836, 578),
        (700, 596), (500, 602), (300, 596), (222, 582),
    ]
    c.poly(hull, fill=pal["hull"], outline=pal["outline"], width=3.0, smooth=8)
    plank_lines(c, hull, 606, 692, 7, shade(pal["hull"], 0.84))
    underwater(c, hull, 662, pal["hull_deep"])
    gun_ports(c, spread(280, 780, 8), 622, s=14)

    # 노(다수)
    oars(c, 258, 792, 10, 646, length=100, ang=56, color="#8a6a44", width=2.6)

    # 상자형 성곽 — 흰 회벽 + 검은 목재 골조
    c.rect([268, 402, 762, 592], fill=pal["wall"], outline=pal["wood_black"], width=3.0)
    for y in (402, 449, 496, 543):
        c.line([(268, y), (762, y)], pal["wood_black"], width=4.5)
    for x in spread(268, 762, 10):
        c.line([(x, 402), (x, 592)], pal["wood_black"], width=3.0)
    # 총안(사격 구멍) — 격자 칸에 교차 배치
    cells = spread(296, 734, 9)
    for i, x in enumerate(cells):
        if i % 2 == 0:
            c.rect([x - 9, 462, x + 9, 478], fill="#17110b")
        else:
            c.rect([x - 9, 509, x + 9, 525], fill="#17110b")

    # 성곽 상부 난간 + 망루
    for x in spread(274, 756, 18):
        c.line([(x, 388), (x, 402)], pal["wood_black"], width=2.0)
    c.line([(268, 388), (762, 388)], pal["wood_black"], width=3.0)
    c.rect([474, 330, 566, 388], fill=pal["wall"], outline=pal["wood_black"], width=2.6)
    c.line([(474, 358), (566, 358)], pal["wood_black"], width=2.0)
    c.poly(
        [(458, 330), (582, 330), (554, 298), (486, 298)],
        fill=pal["wood_black"], outline=pal["outline"], width=2.0,
    )
    c.line([(458, 330), (448, 320)], pal["wood_black"], width=3.0)
    c.line([(582, 330), (592, 320)], pal["wood_black"], width=3.0)

    # 모서리 깃발
    for fx in (282, 748):
        c.line([(fx, 388), (fx, 326)], pal["wood_black"], width=2.2)
        flag(c, fx, 326, 46, 26, pal["flag_red"])
    return c


# ---------------------------------------------------------------- 고바야


def draw_kobaya():
    c = C()
    pal = WAE

    # 작은 돛대 + 돛 + 깃발
    c.line([(505, 574), (505, 348)], pal["mast"], width=3.5)
    sail_japanese(c, pal, 505, 366, 490, 132, sag=8, seams=5)
    c.line([(505, 348), (505, 320)], pal["mast"], width=2.0)
    flag(c, 505, 320, 46, 26, pal["flag_red"])

    # 노보리 한 개(선미)
    c.line([(362, 566), (362, 448)], pal["wood_black"], width=2.2)
    c.line([(362, 452), (382, 452)], pal["wood_black"], width=2.2)
    c.rect(
        [364, 454, 382, 528],
        fill=pal["flag_red"], outline=shade(pal["flag_red"], 0.68), width=1.4,
    )

    # 선체 — 소형 쾌속정, 개방 갑판
    hull = [
        (330, 582), (322, 612), (342, 638), (400, 656), (510, 662), (620, 656),
        (682, 640), (728, 612), (752, 578), (740, 564),
        (660, 580), (520, 588), (400, 586), (338, 572),
    ]
    c.poly(hull, fill=pal["hull"], outline=pal["outline"], width=2.8, smooth=8)
    plank_lines(c, hull, 592, 652, 5, shade(pal["hull"], 0.84))
    underwater(c, hull, 622, pal["hull_deep"])

    # 뱃전 안쪽(개방 선체 느낌) + 늑골
    c.line([(346, 574), (520, 584), (734, 568)], shade(pal["hull"], 0.66), width=2.6, smooth=8)
    for fx in (420, 505, 590):
        c.line([(fx, 586), (fx, 606)], shade(pal["hull"], 0.62), width=2.0)

    # 선미 조타노 + 노 4개
    c.line([(340, 580), (282, 648)], pal["mast"], width=3.5)
    c.line([(282, 648), (268, 664)], pal["mast"], width=6.0)
    oars(c, 400, 660, 4, 614, length=72, ang=52, color="#8a6a44", width=2.2)
    return c


# ---------------------------------------------------------------- 실행

SHIPS = {
    "panokseon": draw_panokseon,
    "geobukseon": draw_geobukseon,
    "sekibune": draw_sekibune,
    "atakebune": draw_atakebune,
    "kobaya": draw_kobaya,
}


def main():
    print("[make_concepts] 함선 콘셉트 이미지 생성 시작 (1024x1024, 흰 배경)")
    for name, fn in SHIPS.items():
        canvas = fn()
        path = canvas.save(name)
        print("[make_concepts] 생성 완료: %s -> %s" % (name, path))
    print("[make_concepts] 전체 %d종 완료: %s" % (len(SHIPS), OUT_DIR))


if __name__ == "__main__":
    main()
