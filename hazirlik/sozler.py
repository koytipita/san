"""Ayrılmış vokalden şarkı sözlerini zamanlı çıkarır (Whisper) ve hecelere bölüp notalara oturtur.

Kullanım: python sozler.py vokal.wav sarki.json [--model large-v3] [--metin sozler.txt]
sarki.json, extract_notes.py çıktısıdır; sözler aynı dosyaya "lyrics" anahtarıyla eklenir.
--metin: şarkının doğru sözleri (düz metin). Whisper'a ipucu olarak verilir, tanımayı düzeltir.
"""
import argparse
import json
import re

VOWELS = set("aeıioöuüâîûAEIİOÖUÜÂÎÛ")
# Whisper'ın sessiz yerlerde uydurduğu bilinen kalıplar (Türkçe altyazı verisinden gelir)
HALLUCINATIONS = re.compile(r"altyaz|abone ol|izlediğiniz için|teşekkürler|m\.k\.|www\.|\.com", re.I)
LINE_GAP = 0.8       # sözler arasında bu kadar boşluk satır sonu sayılır (sn)
LINE_MAX_WORDS = 9   # bundan uzun satırlar en büyük boşluktan bölünür
SNAP = 0.25          # kelime başı bu kadar yakındaki nota başına oturtulur (sn)


def syllables(word):
    """Türkçe heceleme: her hecede bir ünlü; iki ünlü arasındaki son ünsüz sonraki heceye geçer.
    Harf olmayan işaretler (', ., ?) önceki heceye yapışık kalır."""
    letters = [i for i, c in enumerate(word) if c.isalpha()]
    vow = [k for k, i in enumerate(letters) if word[i] in VOWELS]
    if len(vow) < 2:
        return [word]
    cuts = []
    for a, b in zip(vow, vow[1:]):
        k = b - a - 1                      # aradaki ünsüz sayısı
        cut = b if k == 0 else b - 1       # ünsüz yoksa ünlüler arasından, varsa son ünsüzden önce
        cuts.append(letters[cut])
    parts, prev = [], 0
    for c in cuts:
        parts.append(word[prev:c])
        prev = c
    parts.append(word[prev:])
    return parts


def preload_cudnn():
    """Colab'da CTranslate2 cuDNN'i bulamayabiliyor; torch'un getirdiği kitaplıkları önceden yükle."""
    import ctypes
    import glob
    import os
    try:
        import nvidia.cudnn
        import nvidia.cublas
    except ImportError:
        return
    for mod in (nvidia.cublas, nvidia.cudnn):
        for lib in sorted(glob.glob(os.path.join(list(mod.__path__)[0], "lib", "lib*.so*"))):
            try:
                ctypes.CDLL(lib, mode=ctypes.RTLD_GLOBAL)
            except OSError:
                pass


def run_whisper(path, model_name, device, prompt):
    from faster_whisper import WhisperModel
    model = WhisperModel(model_name, device=device, compute_type="float16" if device == "cuda" else "int8")
    segs, _ = model.transcribe(path, language="tr", word_timestamps=True, vad_filter=True,
                               beam_size=5, condition_on_previous_text=False,
                               initial_prompt=prompt)
    words = []
    for s in segs:  # tanıma burada, segmentler okunurken yapılır
        if HALLUCINATIONS.search(s.text):
            continue
        for w in s.words or []:
            text = w.word.strip()
            if text:
                words.append({"start": float(w.start), "end": float(w.end), "text": text,
                              "p": float(w.probability)})
    return words


def transcribe(path, model_name, prompt=None):
    preload_cudnn()
    try:
        return run_whisper(path, model_name, "cuda", prompt)
    except Exception as err:  # GPU yoksa ya da CUDA kitaplığı uymuyorsa işlemcide devam et
        print("GPU kullanılamadı, işlemcide çalışıyor (birkaç kat yavaş):", str(err)[:200])
        return run_whisper(path, model_name, "cpu", prompt)


def voiced_ratio(f0, hop, a, b):
    i0, i1 = int(a / hop), max(int(a / hop) + 1, int(b / hop))
    seg = f0[i0:i1]
    return sum(1 for v in seg if v > 0) / len(seg) if seg else 0.0


def align_word(word, notes, used):
    """Kelimenin hecelerine başlangıç/bitiş verir. Hece sınırları kelimenin içindeki notalara,
    mümkünse notalar arasındaki en büyük boşluklara (ünsüzler) oturtulur."""
    parts = syllables(word["text"])
    ws, we = word["start"], word["end"]
    inside = [j for j, n in enumerate(notes)
              if j not in used and ws - 0.15 <= (n["start"] + n["end"]) / 2 <= we + 0.15]
    if inside:
        first = notes[inside[0]]
        if abs(first["start"] - ws) <= SNAP:
            ws = first["start"]
        we = max(we, notes[inside[-1]]["end"]) if notes[inside[-1]]["end"] - we < 0.6 else we
    starts = None
    if len(inside) >= len(parts):
        # n hece için n-1 sınır: notalar arasından en büyük boşluklu olanlar (sırayı koruyarak)
        gaps = sorted(range(1, len(inside)), key=lambda k: notes[inside[k]]["start"] - notes[inside[k - 1]]["end"],
                      reverse=True)[:len(parts) - 1]
        starts = [notes[inside[0]]["start"]] + [notes[inside[k]]["start"] for k in sorted(gaps)]
        starts[0] = min(starts[0], ws) if abs(starts[0] - ws) <= SNAP else starts[0]
        used.update(inside)
    else:
        # nota sayısı yetmiyorsa kelime süresini harf sayısına göre paylaştır
        lens = [max(1, sum(c.isalpha() for c in p)) for p in parts]
        tot, acc, starts = sum(lens), 0, []
        for L in lens:
            starts.append(ws + (we - ws) * acc / tot)
            acc += L
        used.update(inside)
    ends = starts[1:] + [we]
    return [{"start": round(s, 3), "end": round(max(e, s + 0.05), 3), "text": p}
            for s, e, p in zip(starts, ends, parts)]


def split_lines(words):
    lines, cur = [], []
    for w in words:
        if cur and w["start"] - cur[-1]["end"] > LINE_GAP:
            lines.append(cur)
            cur = []
        cur.append(w)
    if cur:
        lines.append(cur)
    out = []
    while lines:
        ln = lines.pop(0)
        if len(ln) <= LINE_MAX_WORDS:
            out.append(ln)
            continue
        mid = len(ln) // 2
        k = max(range(2, len(ln) - 1), key=lambda i: (ln[i]["start"] - ln[i - 1]["end"]) - 0.02 * abs(i - mid))
        lines[:0] = [ln[:k], ln[k:]]
    return out


def add_lyrics(song, words, source):
    """Whisper kelimelerini hecelere bölüp şarkıya "lyrics" olarak ekler."""
    f0, hop = song.get("f0_midi") or [], song.get("hop", 0.01)
    if f0:  # vokalin hiç ses vermediği yerdeki "kelimeler" uydurmadır
        words = [w for w in words if voiced_ratio(f0, hop, w["start"] - 0.1, w["end"] + 0.1) > 0.1]
    notes = sorted(song["notes"], key=lambda n: n["start"])
    used = set()
    lines, syls = [], []
    for li, ln in enumerate(split_lines(words)):
        first = len(syls)
        for w in ln:
            parts = align_word(w, notes, used)
            for k, s in enumerate(parts):
                s["line"] = li
                if k == len(parts) - 1:
                    s["word_end"] = True
                syls.append(s)
        lines.append({"start": syls[first]["start"], "end": syls[-1]["end"],
                      "text": " ".join(w["text"] for w in ln)})
    song["lyrics"] = {"source": source, "lines": lines, "syllables": syls}
    return len(words)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("vocal")
    ap.add_argument("song_json")
    ap.add_argument("--model", default="large-v3")
    ap.add_argument("--metin", help="doğru sözlerin olduğu metin dosyası (isteğe bağlı)")
    a = ap.parse_args()

    with open(a.song_json, encoding="utf-8") as fh:
        song = json.load(fh)
    prompt = None
    if a.metin:
        with open(a.metin, encoding="utf-8") as fh:
            prompt = " ".join(fh.read().split())[:800]

    words = transcribe(a.vocal, a.model, prompt)
    add_lyrics(song, words, f"whisper {a.model}")
    with open(a.song_json, "w", encoding="utf-8") as fh:
        json.dump(song, fh, ensure_ascii=False)
    ly = song["lyrics"]
    print(f"{len(ly['lines'])} satır, {len(ly['syllables'])} hece")
    for ln in ly["lines"][:6]:
        print(f"  {ln['start']:7.2f}  {ln['text']}")


if __name__ == "__main__":
    main()
