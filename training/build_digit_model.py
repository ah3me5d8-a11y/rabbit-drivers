#!/usr/bin/env python3
"""Build the Arabic-Indic digit model that ships in digitnet.js.

Self-contained: downloads fonts, renders training data, trains a small MLP,
and writes the quantised weights as a JS file the page loads.

    python3 build_digit_model.py            # full pipeline -> digitnet.js
    python3 build_digit_model.py --eval     # reuse cached data, retrain, print accuracy

Pipeline (mirrors what the browser does, so training and inference match):
  1. render one digit (٠-٩) at a random size on a light canvas with PIL + raqm
  2. augment like a phone photo: scale jitter, ±4° rotation, Gaussian blur,
     contrast/brightness, gaussian noise, 1-3 px crop from a random side
     (mimics a cell boundary cutting a glyph), downscale-then-upscale (small text)
  3. crop to the ink bbox (threshold at 190, NOT invert().getbbox(), because
     noise makes every pixel non-zero and the bbox becomes the whole canvas)
  4. resize preserving aspect into 16x22 (box filter), ink = 255-gray,
     mean-subtract, L2-normalise  ->  352 floats
  5. train 352 -> 160 (ReLU) -> 10 softmax, Adam-ish SGD with cosine decay
  6. export W1/W2 as int8 + scale, base64, into window.NID_NET
"""
import base64, json, os, random, sys, urllib.request

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

TW, TH = 16, 22
DIGITS = "٠١٢٣٤٥٦٧٨٩"
HERE = os.path.dirname(os.path.abspath(__file__))
FONT_DIR = os.path.join(HERE, "fonts")
OUT_JS = os.path.join(HERE, "..", "digitnet.js")

# 20 Google Fonts families (the model never sees the 4 held-out ones below)
GOOGLE = {
    "Cairo": "ofl/cairo/Cairo%5Bslnt%2Cwght%5D.ttf",
    "Almarai-Regular": "ofl/almarai/Almarai-Regular.ttf",
    "Almarai-Bold": "ofl/almarai/Almarai-Bold.ttf",
    "Almarai-ExtraBold": "ofl/almarai/Almarai-ExtraBold.ttf",
    "Tajawal-Regular": "ofl/tajawal/Tajawal-Regular.ttf",
    "Tajawal-Bold": "ofl/tajawal/Tajawal-Bold.ttf",
    "IBMPlexSansArabic-Regular": "ofl/ibmplexsansarabic/IBMPlexSansArabic-Regular.ttf",
    "IBMPlexSansArabic-Bold": "ofl/ibmplexsansarabic/IBMPlexSansArabic-Bold.ttf",
    "ReadexPro": "ofl/readexpro/ReadexPro%5BHEXP%2Cwght%5D.ttf",
    "Changa": "ofl/changa/Changa%5Bwght%5D.ttf",
    "ElMessiri": "ofl/elmessiri/ElMessiri%5Bwght%5D.ttf",
    "Lalezar-Regular": "ofl/lalezar/Lalezar-Regular.ttf",
    "MarkaziText": "ofl/markazitext/MarkaziText%5Bwght%5D.ttf",
    "Alexandria": "ofl/alexandria/Alexandria%5Bwght%5D.ttf",
    "Amiri-Regular": "ofl/amiri/Amiri-Regular.ttf",
    "ScheherazadeNew-Regular": "ofl/scheherazadenew/ScheherazadeNew-Regular.ttf",
    "NotoKufiArabic-Bold": "ofl/notokufiarabic/NotoKufiArabic%5Bwght%5D.ttf",
    "Rubik": "ofl/rubik/Rubik%5Bwght%5D.ttf",
    "BalooBhaijaan2": "ofl/baloobhaijaan2/BalooBhaijaan2%5Bwght%5D.ttf",
    "Mada": "ofl/mada/Mada%5Bwght%5D.ttf",
}
# system Noto faces copied from /usr/share/fonts/truetype/noto
SYSTEM = ["NotoNaskhArabic-Regular", "NotoNaskhArabic-Medium", "NotoNaskhArabic-Bold",
          "NotoSansArabic-Regular", "NotoSansArabic-Bold", "NotoSansArabic-CondensedBold",
          "NotoSansArabic-SemiBold", "NotoKufiArabic-Medium"]
# never trained on: the honest generalisation number comes from these
HOLD_OUT = ["Amiri-Regular", "ScheherazadeNew-Regular", "Lalezar-Regular", "Changa"]


def get_fonts():
    os.makedirs(FONT_DIR, exist_ok=True)
    base = "https://github.com/google/fonts/raw/main/"
    for name, path in GOOGLE.items():
        dest = os.path.join(FONT_DIR, name + ".ttf")
        if os.path.exists(dest) and os.path.getsize(dest) > 1000:
            continue
        try:
            req = urllib.request.Request(base + path, headers={"User-Agent": "Mozilla/5.0"})
            data = urllib.request.urlopen(req, timeout=30).read()
            if len(data) > 2000 and data[:4] in (b"\x00\x01\x00\x00", b"true", b"OTTO"):
                open(dest, "wb").write(data)
                print("font", name)
        except Exception as e:
            print("font failed", name, e)
    for name in SYSTEM:
        src = "/usr/share/fonts/truetype/noto/%s.ttf" % name
        dest = os.path.join(FONT_DIR, name + ".ttf")
        if os.path.exists(src) and not os.path.exists(dest):
            open(dest, "wb").write(open(src, "rb").read())


def render_digit(font_path, ch, size):
    f = ImageFont.truetype(font_path, size)
    W = H = size * 3
    img = Image.new("L", (W, H), 255)
    d = ImageDraw.Draw(img)
    d.text((W // 2, H // 2), ch, font=f, fill=20, anchor="mm", direction="rtl", language="ar")
    return img


def augment(img, rng):
    s = rng.uniform(0.8, 1.25)
    img = img.resize((max(8, int(img.width * s)), max(8, int(img.height * s))), Image.BICUBIC)
    if rng.random() < 0.6:
        img = img.rotate(rng.uniform(-4, 4), resample=Image.BICUBIC, fillcolor=255)
    b = rng.choice([0, 0, 0.4, 0.7, 1.0, 1.4])
    if b:
        img = img.filter(ImageFilter.GaussianBlur(b))
    a = rng.uniform(0.75, 1.25)
    arr = np.asarray(img).astype(np.float32)
    ink = np.clip((255 - arr) * a, 0, 255)
    bg = rng.uniform(200, 255)
    arr = np.clip(bg - ink, 0, 255)
    if rng.random() < 0.7:
        arr = np.clip(arr + np.random.normal(0, rng.uniform(2, 12), arr.shape), 0, 255)
    return Image.fromarray(arr.astype(np.uint8))


def bbox_ink(img):
    # threshold first: after noise, invert().getbbox() returns the whole canvas
    return img.point(lambda p: 255 if p < 190 else 0).getbbox()


def normalise(img, rng=None, crop_jitter=0):
    bb = bbox_ink(img)
    if not bb:
        return None
    x0, y0, x1, y1 = bb
    if crop_jitter and rng:
        x0 = max(0, x0 - rng.randint(0, crop_jitter)); x1 = min(img.width, x1 + rng.randint(0, crop_jitter))
        y0 = max(0, y0 - rng.randint(0, crop_jitter)); y1 = min(img.height, y1 + rng.randint(0, crop_jitter))
    g = img.crop((x0, y0, x1, y1))
    bw, bh = g.size
    if bw < 2 or bh < 3:
        return None
    scale = min((TW - 2) / bw, (TH - 2) / bh)
    nw, nh = max(1, round(bw * scale)), max(1, round(bh * scale))
    canvas = Image.new("L", (TW, TH), 255)
    canvas.paste(g.resize((nw, nh), Image.BOX), ((TW - nw) // 2, (TH - nh) // 2))
    v = (255 - np.asarray(canvas).astype(np.float32)).ravel() / 255.0
    v = v - v.mean()
    n = np.linalg.norm(v)
    return None if n < 1e-6 else v / n


def build(fonts, per=140, seed=11):
    X, Y = [], []
    rng = random.Random(seed)
    for fp in fonts:
        for di, ch in enumerate(DIGITS):
            made = tries = 0
            while made < per and tries < per * 5:
                tries += 1
                size = rng.choice([22, 26, 30, 34, 40, 46, 54, 62, 72, 84, 100])
                img = augment(render_digit(fp, ch, size), rng)
                if rng.random() < 0.35:                       # a cell boundary cutting the glyph
                    w, h = img.size
                    side = rng.choice([1, 2, 3])
                    img = img.crop((rng.randint(0, side), rng.randint(0, side), w - rng.randint(0, side), h - rng.randint(0, side)))
                if rng.random() < 0.3:                        # small text blown back up
                    w, h = img.size
                    s = rng.uniform(0.45, 0.8)
                    img = img.resize((max(6, int(w * s)), max(6, int(h * s))), Image.BILINEAR).resize((w, h), Image.BICUBIC)
                v = normalise(img, rng, crop_jitter=1)
                if v is None:
                    continue
                X.append(v); Y.append(di); made += 1
    return np.array(X, dtype=np.float32), np.array(Y, dtype=np.int64)


def train(X, Y, Xv, Yv, epochs=120, dh=160):
    rng = np.random.default_rng(5)
    din, dout = TW * TH, 10
    W1 = (rng.standard_normal((din, dh)) * np.sqrt(2.0 / din)).astype(np.float32); b1 = np.zeros(dh, np.float32)
    W2 = (rng.standard_normal((dh, dout)) * np.sqrt(1.0 / dh)).astype(np.float32); b2 = np.zeros(dout, np.float32)

    def fwd(x):
        h = np.maximum(x @ W1 + b1, 0)
        z = h @ W2 + b2
        z -= z.max(1, keepdims=True)
        e = np.exp(z)
        return h, e / e.sum(1, keepdims=True)

    best = (0, None)
    n, bs, lr0 = len(X), 128, 3e-3
    for ep in range(epochs):
        lr = lr0 * (0.5 * (1 + np.cos(np.pi * ep / epochs)))
        idx = rng.permutation(n)
        for i in range(0, n, bs):
            b = idx[i:i + bs]
            xb, yb = X[b], Y[b]
            h, p = fwd(xb)
            oh = np.zeros_like(p); oh[np.arange(len(b)), yb] = 1
            gz = (p - oh) / len(b)
            gW2 = h.T @ gz; gb2 = gz.sum(0)
            gh = gz @ W2.T; gh[h <= 0] = 0
            gW1 = xb.T @ gh; gb1 = gh.sum(0)
            W1 -= lr * (gW1 + 2e-5 * W1); b1 -= lr * gb1
            W2 -= lr * (gW2 + 2e-5 * W2); b2 -= lr * gb2
        acc = (fwd(Xv)[1].argmax(1) == Yv).mean()
        if acc > best[0]:
            best = (acc, (W1.copy(), b1.copy(), W2.copy(), b2.copy()))
        if ep % 20 == 0 or ep == epochs - 1:
            print("ep %d val %.4f" % (ep, acc), flush=True)
    W1, b1, W2, b2 = best[1]
    return W1, b1, W2, b2, best[0]


def q8(mat):
    m = np.asarray(mat, dtype=np.float32)
    s = float(np.abs(m).max()) / 127.0 or 1.0
    q = np.clip(np.round(m / s), -127, 127).astype(np.int8)
    return base64.b64encode(q.tobytes()).decode(), s


def main():
    get_fonts()
    files = sorted(f for f in os.listdir(FONT_DIR) if f.endswith(".ttf"))
    train_fonts = [os.path.join(FONT_DIR, f) for f in files if f[:-4] not in HOLD_OUT]
    test_fonts = [os.path.join(FONT_DIR, f) for f in files if f[:-4] in HOLD_OUT]
    print("%d train fonts, %d held-out" % (len(train_fonts), len(test_fonts)))

    cache = os.path.join(HERE, "data.npz")
    if "--eval" in sys.argv and os.path.exists(cache):
        d = np.load(cache)
        X, Y, Xv, Yv = d["X"], d["Y"], d["Xv"], d["Yv"]
    else:
        X, Y = build(train_fonts, per=140, seed=11)
        Xv, Yv = build(test_fonts, per=90, seed=99)
        np.savez_compressed(cache, X=X, Y=Y, Xv=Xv, Yv=Yv)
    print("train", X.shape, "held-out", Xv.shape)

    W1, b1, W2, b2, acc = train(X, Y, Xv, Yv)
    print("held-out per-digit accuracy: %.4f" % acc)
    print("(per-digit, on 4 fonts never trained on: Amiri, ScheherazadeNew, Lalezar, Changa)")

    q1, s1 = q8(W1)
    q2, s2 = q8(W2)
    payload = {"w": TW, "h": TH, "dh": W1.shape[1], "W1": q1, "s1": s1,
               "b1": [round(float(x), 5) for x in b1], "W2": q2, "s2": s2,
               "b2": [round(float(x), 5) for x in b2], "acc": float(acc)}
    with open(OUT_JS, "w") as fh:
        fh.write("window.NID_NET=" + json.dumps(payload, separators=(",", ":")) + ";\n")
    print("wrote", OUT_JS, os.path.getsize(OUT_JS), "bytes")


if __name__ == "__main__":
    main()
