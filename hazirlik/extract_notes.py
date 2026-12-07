"""Ayrılmış vokal dosyasından perde eğrisi (f0) ve nota dizisi çıkarır.

Kullanım: python extract_notes.py vokal.wav cikti_adi
Çıktılar: cikti_adi.json (notalar + f0 eğrisi), cikti_adi.mid, cikti_adi.png
"""
import json
import sys

import librosa
import numpy as np
import pretty_midi
import torch
from scipy.ndimage import median_filter

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
HOP = 0.01            # 10 ms
MIN_NOTE = 0.10       # en kısa nota (sn)
MAX_GAP = 0.06        # aynı perdedeki notalar arasındaki bu kadar boşluk birleştirilir
HYSTERESIS = 0.7      # yeni notaya geçmek için yarım tondan bu kadar uzaklaşmak gerek
RMS_GATE_DB = -45     # bu seviyenin altındaki kareler sessiz sayılır (ayırma artıkları)


def note_name(m):
    return f"{NOTE_NAMES[m % 12]}{m // 12 - 1}"


def f0_curve(path):
    from torchfcpe import spawn_bundled_infer_model
    y, sr = librosa.load(path, sr=16000, mono=True)
    n = int(len(y) / sr / HOP)
    model = spawn_bundled_infer_model("cpu" if not torch.cuda.is_available() else "cuda")
    wav = torch.from_numpy(y).float()[None, :, None]
    f0 = model.infer(wav, sr=sr, decoder_mode="local_argmax", threshold=0.006,
                     f0_min=65, f0_max=1200, interp_uv=False,
                     output_interp_target_length=n)
    f0 = f0.squeeze().cpu().numpy()
    # sessiz bölgeleri at
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=int(sr * HOP))[0][:n]
    rms_db = librosa.amplitude_to_db(rms, ref=np.max(rms))
    f0[:len(rms_db)][rms_db < RMS_GATE_DB] = 0
    return f0


def segment(f0):
    voiced = f0 > 0
    midi = np.zeros_like(f0)
    midi[voiced] = 69 + 12 * np.log2(f0[voiced] / 440.0)
    # oktav sıçramaları ve anlık sapmalar: yerel medyandan 6 yarım tondan fazla uzaklaşan kareleri at
    filled = midi.copy()
    if voiced.any():
        idx = np.arange(len(midi))
        filled[~voiced] = np.interp(idx[~voiced], idx[voiced], midi[voiced])
    local = median_filter(filled, size=51)
    spikes = voiced & (np.abs(midi - local) > 6)
    midi[spikes] = 0
    voiced &= ~spikes
    smooth = median_filter(midi, size=7)
    smooth[~voiced] = 0

    notes = []
    cur = None  # [start_idx, end_idx, pitch, values]
    for i, m in enumerate(smooth):
        if m <= 0:
            if cur:
                notes.append(cur)
                cur = None
            continue
        if cur and abs(m - cur[2]) < HYSTERESIS:
            cur[1] = i
            cur[3].append(m)
        else:
            if cur:
                notes.append(cur)
            cur = [i, i, round(m), [m]]

    if cur:
        notes.append(cur)

    # aynı perdede yakın notaları birleştir
    merged = []
    for n in notes:
        if merged and n[2] == merged[-1][2] and (n[0] - merged[-1][1]) * HOP <= MAX_GAP:
            merged[-1][1] = n[1]
            merged[-1][3] += n[3]
        else:
            merged.append(n)

    out = []
    for s, e, _, vals in merged:
        dur = (e - s + 1) * HOP
        if dur < MIN_NOTE:
            continue
        center = float(np.median(vals))
        p = int(round(center))
        out.append({
            "start": round(s * HOP, 3),
            "end": round((e + 1) * HOP, 3),
            "midi": p,
            "name": note_name(p),
            "cents_off": round((center - p) * 100, 1),  # şarkıcının ortalama sapması
        })
    return out, np.where(voiced, midi, 0)


def main(path, outbase):
    f0 = f0_curve(path)
    notes, midi = segment(f0)

    with open(outbase + ".json", "w") as fh:
        json.dump({
            "hop": HOP,
            "notes": notes,
            "f0_midi": [round(float(x), 2) if x > 0 else 0 for x in midi],
        }, fh)

    pm = pretty_midi.PrettyMIDI()
    inst = pretty_midi.Instrument(program=52)  # koro "aah"
    for n in notes:
        inst.notes.append(pretty_midi.Note(100, n["midi"], n["start"], n["end"]))
    pm.instruments.append(inst)
    pm.write(outbase + ".mid")

    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    t = np.arange(len(midi)) * HOP
    fig, axes = plt.subplots(2, 1, figsize=(18, 8))
    for ax, (a, b) in zip(axes, [(0, t[-1]), (40, 70)]):
        for n in notes:
            ax.add_patch(plt.Rectangle((n["start"], n["midi"] - 0.4), n["end"] - n["start"], 0.8,
                                       color="#4a7fd4", alpha=0.6))
        m = np.where(midi > 0, midi, np.nan)
        ax.plot(t, m, color="#d44a4a", lw=0.7)
        ax.set_xlim(a, min(b, t[-1]))
        vals = [n["midi"] for n in notes] or [60]
        ax.set_ylim(min(vals) - 2, max(vals) + 2)
        ticks = range(min(vals) - 1, max(vals) + 2)
        ax.set_yticks(list(ticks))
        ax.set_yticklabels([note_name(x) for x in ticks], fontsize=7)
        ax.grid(axis="y", alpha=0.3)
        ax.set_xlabel("saniye")
    axes[0].set_title("Tüm şarkı: mavi = çıkarılan notalar, kırmızı = vokalin gerçek perde eğrisi")
    axes[1].set_title("Yakın görünüm: 40-70. saniyeler")
    plt.tight_layout()
    plt.savefig(outbase + ".png", dpi=110)

    vals = [n["midi"] for n in notes]
    print(f"{len(notes)} nota, aralık {note_name(min(vals))}–{note_name(max(vals))}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
