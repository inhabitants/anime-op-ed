"""De onde vem o video: disco ou link.

YouTube passa pelo yt-dlp e fica em cache local, entao decupar o mesmo link
duas vezes nao baixa duas vezes.
"""

import hashlib
import os
import re
import subprocess
import sys

CACHE = os.path.join(os.path.expanduser("~"), ".cache", "decupagem")
URL = re.compile(r"^https?://", re.I)


def resolver(entrada, altura=720):
    """Devolve (caminho_local, titulo, origem)."""
    if not URL.match(entrada):
        p = os.path.abspath(entrada)
        if not os.path.exists(p):
            raise FileNotFoundError(f"nao achei: {p}")
        return p, os.path.splitext(os.path.basename(p))[0], "local"

    os.makedirs(CACHE, exist_ok=True)
    chave = hashlib.sha1(entrada.encode()).hexdigest()[:12]
    alvo = os.path.join(CACHE, f"{chave}.mp4")
    if os.path.exists(alvo) and os.path.getsize(alvo) > 10_000:
        return alvo, _titulo_cache(chave, entrada), "youtube (cache)"

    if not _tem("yt-dlp"):
        raise RuntimeError(
            "link precisa de yt-dlp. instale com: pip install -U yt-dlp")

    print(f"[decupa] baixando {entrada} ...", file=sys.stderr)
    # vertical (reel, short) tem a altura no lado comprido: 720x1280 nao passa
    # em height<=720 e o yt-dlp desiste. o segundo ramo mede pelo lado curto.
    fmt = (f"bestvideo[height<={altura}][ext=mp4]+bestaudio[ext=m4a]"
           f"/bestvideo[width<={altura}][ext=mp4]+bestaudio[ext=m4a]"
           f"/best[height<={altura}]/best")
    r = subprocess.run(
        ["yt-dlp", "-f", fmt, "--merge-output-format", "mp4",
         "-o", alvo, "--no-playlist", "--no-warnings", entrada],
        capture_output=True, text=True)
    if r.returncode != 0 or not os.path.exists(alvo):
        erro = (r.stderr or r.stdout or "")[-1200:]
        dica = ""
        if "403" in erro or "Forbidden" in erro or "nsig" in erro:
            # o YouTube troca a assinatura do player de tempos em tempos e
            # yt-dlp velho leva 403. e o erro mais comum aqui.
            dica = ("\n\nyt-dlp velho leva 403 quando o YouTube troca a "
                    "assinatura do player. Atualize:\n    pip install -U yt-dlp")
        raise RuntimeError(f"yt-dlp falhou:\n{erro}{dica}")

    titulo = _puxar_titulo(entrada)
    with open(os.path.join(CACHE, f"{chave}.titulo"), "w", encoding="utf-8") as f:
        f.write(titulo)
    return alvo, titulo, "youtube"


def _titulo_cache(chave, fallback):
    p = os.path.join(CACHE, f"{chave}.titulo")
    if os.path.exists(p):
        return open(p, encoding="utf-8").read().strip()
    return fallback


def _puxar_titulo(url):
    # --no-playlist tambem AQUI: sem ele, link com &list= faz o yt-dlp tentar
    # resolver a playlist inteira e devolver vazio, e o titulo do acervo vira
    # a URL crua.
    r = subprocess.run(
        ["yt-dlp", "--get-title", "--no-warnings", "--no-playlist", url],
        capture_output=True, text=True, encoding="utf-8", errors="replace")
    return (r.stdout.strip() or url) if r.returncode == 0 else url


def _tem(cmd):
    from shutil import which
    return which(cmd) is not None


def probe(path):
    """Metadados de container, direto do ffprobe."""
    import json
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries",
         "format=duration,bit_rate,size:stream=codec_name,codec_type,width,height,r_frame_rate,nb_frames",
         "-of", "json", path], capture_output=True, text=True)
    if r.returncode != 0:
        return {}
    d = json.loads(r.stdout)
    vid = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), {})
    aud = next((s for s in d.get("streams", []) if s.get("codec_type") == "audio"), {})
    fmt = d.get("format", {})
    fr = vid.get("r_frame_rate", "0/1")
    try:
        num, den = fr.split("/")
        fps = round(float(num) / float(den), 3)
    except Exception:
        fps = None
    return dict(
        codec=vid.get("codec_name"), w=vid.get("width"), h=vid.get("height"),
        container_fps=fps, tem_audio=bool(aud),
        codec_audio=aud.get("codec_name"),
        dur=round(float(fmt.get("duration", 0)), 2),
        bitrate_kbps=round(int(fmt.get("bit_rate", 0)) / 1000) if fmt.get("bit_rate") else None,
        tamanho_mb=round(int(fmt.get("size", 0)) / 1e6, 1) if fmt.get("size") else None,
    )
