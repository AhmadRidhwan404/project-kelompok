"""Absensi Wajah versi web. Jalankan: py app.py  (lalu buka http://localhost:5000)"""
import base64, csv, json, os, shutil, threading, webbrowser
from datetime import datetime
import cv2, numpy as np
from flask import Flask, jsonify, render_template, request, send_file

BASE = os.path.dirname(os.path.abspath(__file__))
DATASET, MODEL, LABELS, CSV = (os.path.join(BASE, n) for n in ("dataset", "model.yml", "labels.json", "absensi.csv"))
JUMLAH, UKURAN, STREAK = 30, (200, 200), 3
app = Flask(__name__)
lock = threading.RLock()
S = {"rec": None, "peta": {}, "streak": {}, "hari": "", "sudah": set()}
det = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")
os.makedirs(DATASET, exist_ok=True)


def decode(u): return cv2.imdecode(np.frombuffer(base64.b64decode(u.split(",", 1)[-1]), np.uint8), cv2.IMREAD_COLOR)
def baca(p): return cv2.imdecode(np.fromfile(p, np.uint8), cv2.IMREAD_GRAYSCALE)
def tulis(p, im): open(p, "wb").write(cv2.imencode(".jpg", im)[1].tobytes())
def bersih(n): return "".join(c for c in (n or "") if c.isalnum() or c in " _-").strip()
def hari(): return datetime.now().strftime("%Y-%m-%d") 


def deteksi(abu):
    m = max(60, int(abu.shape[1] * 0.125))
    return [tuple(int(v) for v in r) for r in det.detectMultiScale(abu, 1.2, 5, minSize=(m, m))]


def rows():
    if not os.path.exists(CSV): return []
    with open(CSV, newline="", encoding="utf-8") as f: return list(csv.DictReader(f))


def catat(nama):
    n = datetime.now(); baru = not os.path.exists(CSV)
    with open(CSV, "a", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        if baru: w.writerow(["Tanggal", "Jam", "Nama"])
        w.writerow([n.strftime("%Y-%m-%d"), n.strftime("%H:%M:%S"), nama])
    return n.strftime("%H:%M:%S")


def muat_model():
    if os.path.exists(MODEL) and os.path.exists(LABELS):
        r = cv2.face.LBPHFaceRecognizer_create(); r.read(MODEL)
        S["rec"] = r
        S["peta"] = {int(k): v for k, v in json.load(open(LABELS, encoding="utf-8")).items()}


def latih():
    g, ids, peta = [], [], {}
    for i, n in enumerate(sorted(os.listdir(DATASET))):
        d = os.path.join(DATASET, n)
        if not os.path.isdir(d): continue
        peta[i] = n
        for b in os.listdir(d):
            im = baca(os.path.join(d, b))
            if im is not None: g.append(cv2.resize(im, UKURAN)); ids.append(i)
    if not g: return None
    r = cv2.face.LBPHFaceRecognizer_create(); r.train(g, np.array(ids)); r.write(MODEL)
    json.dump(peta, open(LABELS, "w", encoding="utf-8"))
    muat_model()
    return len(peta), len(g)


@app.get("/")
def index(): return render_template("index.html")


@app.get("/api/status")
def status():
    orang = [{"nama": n, "foto": len(os.listdir(os.path.join(DATASET, n)))}
             for n in sorted(os.listdir(DATASET)) if os.path.isdir(os.path.join(DATASET, n))]
    return jsonify(terlatih=S["rec"] is not None, orang=orang)


@app.post("/api/absen/frame")
def absen():
    d = request.get_json(force=True); frame = decode(d["image"]); batas = float(d.get("batas", 70))
    with lock:
        if S["rec"] is None: return jsonify(error="Model belum ada. Daftarkan wajah dulu."), 409
        if S["hari"] != hari():
            S["hari"] = hari(); S["sudah"] = {r["Nama"] for r in rows() if r["Tanggal"] == hari()}
        abu = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        hasil, baru, sudah, ada = [], [], [], set()
        for (x, y, w, h) in deteksi(abu):
            i, conf = S["rec"].predict(cv2.resize(abu[y:y + h, x:x + w], UKURAN))
            nama = S["peta"].get(i, "Unknown"); kenal = conf < batas and nama != "Unknown"
            if kenal:
                ada.add(nama); S["streak"][nama] = S["streak"].get(nama, 0) + 1
                if S["streak"][nama] >= STREAK:
                    if nama in S["sudah"]: sudah.append(nama)
                    else: S["sudah"].add(nama); baru.append({"nama": nama, "jam": catat(nama)})
            hasil.append({"box": [x, y, w, h], "nama": nama, "conf": round(float(conf)), "kenal": kenal})
        for n in list(S["streak"]):
            if n not in ada: S["streak"][n] = 0
    return jsonify(wajah=hasil, baru=baru, sudah=sudah)


@app.post("/api/daftar/mulai")
def daftar_mulai():
    nama = bersih(request.get_json(force=True).get("nama"))
    if not nama: return jsonify(error="Nama tidak valid"), 400
    f = os.path.join(DATASET, nama)
    if os.path.isdir(f): shutil.rmtree(f)
    os.makedirs(f)
    return jsonify(nama=nama, target=JUMLAH)


@app.post("/api/daftar/frame")
def daftar_frame():
    d = request.get_json(force=True); f = os.path.join(DATASET, bersih(d.get("nama")))
    if not os.path.isdir(f): return jsonify(error="Mulai pendaftaran dulu"), 400
    abu = cv2.cvtColor(decode(d["image"]), cv2.COLOR_BGR2GRAY)
    w_ = deteksi(abu); n = len(os.listdir(f)); box = None
    if w_:
        x, y, w, h = max(w_, key=lambda r: r[2] * r[3]); box = [x, y, w, h]
        if n < JUMLAH:
            n += 1; tulis(os.path.join(f, f"{n}.jpg"), cv2.resize(abu[y:y + h, x:x + w], UKURAN))
    return jsonify(jumlah=n, target=JUMLAH, selesai=n >= JUMLAH, box=box)


@app.post("/api/latih")
def api_latih():
    with lock: r = latih()
    if r is None: return jsonify(error="Dataset kosong"), 400
    return jsonify(orang=r[0], foto=r[1])


@app.get("/api/rekap")
def rekap(): return jsonify(data=rows()[::-1])


@app.get("/api/rekap.csv")
def rekap_csv():
    if not os.path.exists(CSV): return jsonify(error="Belum ada data"), 404
    return send_file(CSV, as_attachment=True, download_name="absensi.csv")


if __name__ == "__main__":
    if det.empty():
        raise SystemExit('haarcascade tidak ditemukan. Jalankan: py -m pip install "opencv-contrib-python<5"')
    muat_model()
    threading.Timer(1.2, lambda: webbrowser.open("http://localhost:5000")).start()
    app.run(port=5000, threaded=True)
