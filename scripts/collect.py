"""Collect dated public bulletins, station measurements and warnings for the site."""
import argparse
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from html import unescape
import json
from pathlib import Path
import re
import subprocess
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo

LOCAL = ZoneInfo("America/Sao_Paulo")
SACE = "https://sace.sgb.gov.br"
STATION = SACE + "/niveis/api/dados/taquari_1_cota.csv"
BULLETIN = SACE + "/bacia_taquari/ultimo_boletim.php"
DEFESA = "https://www.defesacivil.rs.gov.br"
WARNINGS = DEFESA + "/avisos-e-boletins"
ALERTS = DEFESA + "/avisos-e-alertas-6ad7aa4f35d41"
WEATHER = (
    "https://api.open-meteo.com/v1/forecast?latitude=-29.502,-29.467"
    "&longitude=-51.966,-51.961&hourly=precipitation"
    "&timezone=America%2FSao_Paulo&forecast_days=4&timeformat=unixtime"
)
MAX_SIZE = 12_000_000

def now():
    return datetime.now(timezone.utc).replace(microsecond=0)

def get(url):
    req = Request(url, headers={"User-Agent": "Antes-do-Corte/1.0 (public flood dashboard)"})
    with urlopen(req, timeout=15) as response:
        content = response.read(MAX_SIZE + 1)
        if len(content) > MAX_SIZE:
            raise ValueError("Resposta excedeu o limite de tamanho")
        return content, quote(response.url, safe=":/?%&=-_.+")

def read_station():
    data, _ = get(STATION)
    observed = []
    for row in csv.DictReader(data.decode("utf-8-sig").splitlines(), delimiter=";"):
        try:
            when = datetime.fromisoformat(row["data_hora_medicao"]).replace(tzinfo=LOCAL)
            value = Decimal(row["indice"])
            if value.is_finite() and -500 <= value <= 10000 and when <= now() + timedelta(minutes=5):
                observed.append((when, float(value)))
        except (ValueError, KeyError, ArithmeticError):
            continue
    when, latest = max(observed)
    sorted_observed = sorted(dict(observed).items())
    series = [{"at": stamp.isoformat(), "cm": cm} for stamp, cm in sorted_observed
              if stamp >= when - timedelta(hours=24)]
    previous = dict(sorted_observed).get(when - timedelta(hours=1))
    trend = round(latest - previous, 2) if previous is not None else None
    return {"at": when.isoformat(), "cm": latest, "checkedAt": now().isoformat(), "url": STATION,
            "series": series, "trendCm": trend}

def local_date(value):
    return datetime.strptime(value, "%d/%m/%Y %H:%M").replace(tzinfo=LOCAL)

def read_bulletin():
    PDF, url = get(BULLETIN)
    if urlsplit(url).hostname not in {"sace.sgb.gov.br", "www.sgb.gov.br"}:
        raise ValueError("URL de boletim fora dos domínios SGB")
    text = subprocess.run(
        ["pdftotext", "-f", "1", "-l", "1", "-layout", "-", "-"],
        input=PDF, stdout=subprocess.PIPE, check=True, timeout=15,
    ).stdout.decode()
    stamp = r"\d{2}/\d{2}/\d{4}\s+\d{2}:\d{2}"
    ref = re.search(r"(?:deste boletim são|dos dados deste boletim é)\s*:\s*(" + stamp + ")", text, re.I)
    if not ref:
        ref = re.search(r"(" + stamp + ")", text)
    row = re.search(r"^.*?\bEstrela\s+Rio Taquari\s+(?:Lajeado|Estrela)\s+(.+)$", text, re.M)
    if not ref or not row:
        raise ValueError("Não foi possível confirmar a referência e a linha da estação")
    reference = local_date(" ".join(ref[1].split()))
    columns = re.split(r"\s{2,}", row[1].strip())
    prediction = None
    if len(columns) >= 5:
        remaining = " ".join(columns[5:])
        if remaining and not remaining.startswith("#"):
            match = re.search(r"\b(\d{2,5})\s*(?:[▲▼↑↓=]\s*)?(" + stamp + ")", remaining)
            if not match:
                raise ValueError("Formato de previsão da estação não reconhecido")
            target = local_date(" ".join(match[2].split()))
            horizon = (target - reference).total_seconds() / 3600
            if 0 < horizon <= 48:
                prediction = {"cm": int(match[1]), "targetAt": target.isoformat(), "hours": horizon}
    else:
        raise ValueError("Colunas do boletim incompletas")
    return {"url": url, "referenceAt": reference.isoformat(),
            "prediction": prediction, "checkedAt": now().isoformat()}

def clean(value):
    return " ".join(unescape(re.sub("<[^>]+>", "", value)).split())

def read_defesa():
    items = {}
    healthy = False
    for page in (WARNINGS, ALERTS):
        try:
            data, _ = get(page)
        except OSError:
            continue
        match = re.search(r'<div class="avisos_alertas">(.*?)</section>', data.decode(), re.S)
        if not match:
            continue
        for row in re.findall(r'<li class="media">(.*?)</li>', match[1], re.S):
            found = re.search(r'<time datetime="([^"]+)"', row)
            heading = re.search(r'<h3 class="media-heading">\s*<a href="(/[^"/][^"]*)"[^>]*>(.*?)</a>', row, re.S)
            if not found or not heading:
                continue
            at = datetime.fromisoformat(found[1])
            if at.tzinfo is None:
                continue
            url = urljoin(DEFESA, unescape(heading[1]))
            title = clean(heading[2])
            local = bool(re.search(r"\b(?:estrela|lajeado|vale do taquari)\b", title, re.I))
            items[url] = {"title": title, "url": url, "at": at.isoformat(), "local": local}
            healthy = True
    if not healthy:
        raise ValueError("Lista de avisos do portal indisponível")
    return {"checkedAt": now().isoformat(),
            "items": sorted(items.values(), key=lambda item: item["at"], reverse=True)}

def read_weather():
    data, _ = get(WEATHER)
    series = json.loads(data)
    if not isinstance(series, list) or len(series) != 2 or any(
        len(entry.get("hourly", {}).get("precipitation", [])) < 48 for entry in series
    ):
        raise ValueError("Séries horárias do Open-Meteo incompletas")
    return {"at": now().isoformat(), "series": series}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=Path)
    parser.add_argument("--previous-url")
    options = parser.parse_args()
    snapshot = {}
    if options.output.exists():
        snapshot = json.loads(options.output.read_text())
    if options.previous_url:
        try:
            previous = json.loads(get(options.previous_url)[0])
            for field in ("measurement", "bulletin", "defesa", "rain"):
                saved = previous.get(field)
                if saved and saved.get("checkedAt", saved.get("at", "")) > (
                    snapshot.get(field, {}).get("checkedAt", snapshot.get(field, {}).get("at", ""))
                ):
                    snapshot[field] = saved
        except (OSError, ValueError):
            pass
    collectors = {"measurement": read_station, "bulletin": read_bulletin,
                  "defesa": read_defesa, "rain": read_weather}
    with ThreadPoolExecutor(max_workers=len(collectors)) as pool:
        jobs = {field: pool.submit(collector) for field, collector in collectors.items()}
        for field, job in jobs.items():
            try:
                value = job.result()
                if field == "measurement" and field in snapshot:
                    if datetime.fromisoformat(value["at"]) < datetime.fromisoformat(snapshot[field]["at"]):
                        print("measurement: a fonte retornou uma leitura anterior")
                        continue
                snapshot[field] = value
                print(field + ": atualização concluída")
            except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
                print(field + ": " + str(error))
    temporary = options.output.with_suffix(".tmp")
    temporary.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")) + "\n")
    temporary.replace(options.output)

if __name__ == "__main__":
    main()
