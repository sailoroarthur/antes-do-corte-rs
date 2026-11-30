"""Relay recent official local notices to an authorized institutional registry."""

import argparse
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from threading import Thread
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from uuid import uuid4


SOURCE = "Defesa Civil do Rio Grande do Sul"
OFFICIAL_HOSTS = {
    "defesacivil.rs.gov.br",
    "www.defesacivil.rs.gov.br",
    "www3.defesacivil.rs.gov.br",
}
LEDGER = "refs/heads/adc-notification-ledger"
MAX_CHECK_AGE = timedelta(minutes=90)
MAX_NOTICE_AGE = timedelta(hours=24)


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        return None


OPENER = build_opener(NoRedirect())


def https_url(value):
    if not isinstance(value, str) or re.search(r"[\s\x00-\x1f]", value):
        raise ValueError("URL HTTPS inválida")
    url = urlsplit(value)
    if url.scheme != "https" or not url.hostname or url.username or url.password or url.fragment:
        raise ValueError("URL HTTPS inválida")
    return url


def timestamp(value):
    if not isinstance(value, str):
        raise ValueError("Horário inválido")
    date = datetime.fromisoformat(value)
    if date.tzinfo is None:
        raise ValueError("Horário sem fuso")
    return date.astimezone(timezone.utc)


def load_registry(raw):
    entries = json.loads(raw or "[]")
    if not isinstance(entries, list) or len(entries) > 20:
        raise ValueError("O cadastro precisa ser uma lista com até 20 canais")
    channels = []
    seen = set()
    for entry in entries:
        if not isinstance(entry, dict) or entry.get("authorized") is not True:
            continue
        name = entry.get("id")
        institution = entry.get("institution")
        bearer = entry.get("bearer")
        if not isinstance(name, str) or not re.fullmatch("[a-z0-9-]{1,64}", name):
            raise ValueError("Identificador de canal inválido")
        if name in seen or not isinstance(institution, str) or not institution.strip():
            raise ValueError("Instituição ausente ou canal duplicado")
        if not isinstance(bearer, str) or not re.fullmatch(r"[A-Za-z0-9._~+/=-]{16,2048}", bearer):
            raise ValueError("Credencial de webhook inválida")
        endpoint = entry.get("url")
        https_url(endpoint)
        seen.add(name)
        channels.append((name, endpoint, bearer))
    return channels


def recent_notices(snapshot, now):
    feed = snapshot["defesa"]
    checked = timestamp(feed["checkedAt"])
    if not now - MAX_CHECK_AGE <= checked <= now + timedelta(minutes=5):
        raise ValueError("A consulta oficial está desatualizada")
    for item in feed["items"]:
        if item.get("local") is not True:
            continue
        published = timestamp(item["at"])
        if not now - MAX_NOTICE_AGE <= published <= now:
            continue
        official = https_url(item["url"])
        if official.hostname not in OFFICIAL_HOSTS or official.port not in (443, None) or not official.path.strip("/"):
            continue
        canonical = f"https://www.defesacivil.rs.gov.br{official.path.rstrip('/')}"
        title = item["title"]
        if not isinstance(title, str) or not title.strip() or len(title) > 500:
            continue
        yield canonical, {"fonte": SOURCE, "publicadoEm": item["at"],
                          "titulo": title, "url": item["url"]}


class GitLedger:
    def __init__(self, directory, remote="origin"):
        self.directory = directory
        self.remote = remote
        result = self.git("ls-remote", remote, LEDGER).strip()
        self.parent = result.split()[0] if result else None
        self.keys = set()
        if self.parent:
            self.git("fetch", "--quiet", "--no-tags", remote, LEDGER)
            self.keys.update(self.git("show", f"{self.parent}:reservas.txt").splitlines())

    def git(self, *args, data=None):
        result = subprocess.run(
            ["git", *args], cwd=self.directory, input=data, text=True,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            env={**os.environ, "GIT_AUTHOR_NAME": "Antes do Corte",
                 "GIT_COMMITTER_NAME": "Antes do Corte",
                 "GIT_AUTHOR_EMAIL": "41898282+github-actions[bot]@users.noreply.github.com",
                 "GIT_COMMITTER_EMAIL": "41898282+github-actions[bot]@users.noreply.github.com"},
            timeout=25, check=False,
        )
        if result.returncode:
            raise RuntimeError(f"Git falhou na operação de registro {args[0]}")
        return result.stdout

    def reserve(self, key):
        if key in self.keys:
            return False
        records = sorted(self.keys | {key})
        blob = self.git("hash-object", "-w", "--stdin", data="\n".join(records) + "\n").strip()
        tree = self.git("mktree", data=f"100644 blob {blob}\treservas.txt\n").strip()
        parents = ["-p", self.parent] if self.parent else []
        # Concurrent identical reservations must produce different commits for the lease check.
        commit = self.git("commit-tree", tree, *parents, "-m", "Registra tentativa de notificação",
                          "-m", str(uuid4())).strip()
        self.git("push", "--quiet", f"--force-with-lease={LEDGER}:{self.parent or ''}",
                 self.remote, f"{commit}:{LEDGER}")
        self.parent = commit
        self.keys.add(key)
        return True


def relay(channels, notices, ledger):
    totals = {"entregues": 0, "duplicatasEvitadas": 0, "falhas": 0}
    for canonical, notice in notices:
        for channel_id, endpoint, bearer in channels:
            key = sha256(f"{SOURCE}\n{canonical}\n{channel_id}".encode()).hexdigest()
            if not ledger.reserve(key):
                totals["duplicatasEvitadas"] += 1
                continue
            request = Request(
                endpoint, data=json.dumps(notice, ensure_ascii=False).encode(),
                headers={"Content-Type": "application/json; charset=utf-8",
                         "Idempotency-Key": key, "Authorization": f"Bearer {bearer}"},
                method="POST",
            )
            try:
                with OPENER.open(request, timeout=12) as response:
                    if not 200 <= response.status < 300:
                        raise ValueError("Resposta sem confirmação")
            except (URLError, ValueError, OSError):
                totals["falhas"] += 1
            else:
                totals["entregues"] += 1
    return totals


def production():
    channels = load_registry(os.getenv("ADC_CHANNELS_JSON"))
    if not channels:
        print("Nenhum canal institucional autorizado cadastrado. Zero envios externos.")
        return 0
    snapshot_url = os.environ["ADC_SNAPSHOT_URL"]
    https_url(snapshot_url)
    with OPENER.open(snapshot_url, timeout=15) as response:
        snapshot = json.loads(response.read(1_000_000))
    results = relay(channels, list(recent_notices(snapshot, datetime.now(timezone.utc))),
                    GitLedger(Path(__file__).resolve().parents[1]))
    print(json.dumps(results))
    return int(bool(results["falhas"]))


def sandbox(output):
    inbox = []

    class TestInbox(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_POST(self):
            if self.path != "/caixa-de-teste" or self.headers.get("Authorization") != "Bearer credencial-de-teste":
                self.send_error(HTTPStatus.FORBIDDEN)
                return
            receipt = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            inbox.append({"mensagem": receipt, "idempotencyKey": self.headers["Idempotency-Key"],
                          "recebidoEm": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
                          "statusHTTP": HTTPStatus.ACCEPTED.value})
            self.send_response(HTTPStatus.ACCEPTED)
            self.end_headers()

    case_path = Path(__file__).resolve().parents[1] / "dist" / "caso-julho.json"
    case = json.loads(case_path.read_text(encoding="utf-8"))
    official = case["alert"]
    local_item = {"title": official["title"], "at": official["at"], "local": True,
                  "url": case["sources"][official["source"]]["url"]}
    replay_time = timestamp(official["at"]) + timedelta(minutes=5)
    snapshot = {"defesa": {"checkedAt": replay_time.isoformat(),
                           "items": [local_item, {**local_item, "local": False},
                                     {**local_item, "at": (replay_time - timedelta(days=2)).isoformat()},
                                     {**local_item, "url": "https://example.com/teste"}]}}
    assert load_registry(json.dumps([{"authorized": False}])) == []
    notices = list(recent_notices(snapshot, replay_time))
    current = datetime.now(timezone.utc)
    assert not list(recent_notices({"defesa": {"checkedAt": current.isoformat(),
                                               "items": [local_item]}}, current))
    assert len(notices) == 1
    with tempfile.TemporaryDirectory() as temporary, ThreadingHTTPServer(("127.0.0.1", 0), TestInbox) as server:
        base = Path(temporary)
        remote = base / "remote.git"
        subprocess.run(["git", "init", "--quiet", "--bare", str(remote)], check=True)
        working = base / "working"
        subprocess.run(["git", "init", "--quiet", str(working)], check=True)
        server_thread = Thread(target=server.serve_forever, daemon=True)
        server_thread.start()
        try:
            channel = ("caixa-local", f"http://127.0.0.1:{server.server_port}/caixa-de-teste",
                       "credencial-de-teste")
            first_reader = GitLedger(working, str(remote))
            concurrent_reader = GitLedger(working, str(remote))
            first = relay([channel], notices, first_reader)
            try:
                relay([channel], notices, concurrent_reader)
            except RuntimeError as error:
                assert str(error).endswith(" push")
            else:
                raise AssertionError("O registro concorrente deveria falhar antes do envio")
            second = relay([channel], notices, GitLedger(working, str(remote)))
        finally:
            server.shutdown()
            server_thread.join()
    assert first == {"entregues": 1, "duplicatasEvitadas": 0, "falhas": 0}
    assert second == {"entregues": 0, "duplicatasEvitadas": 1, "falhas": 0}
    assert len(inbox) == 1 and inbox[0]["mensagem"]["fonte"] == SOURCE
    assert inbox[0]["mensagem"]["publicadoEm"] == official["at"]
    report = {"modo": "replay de alerta oficial arquivado em caixa HTTP local",
              "relogioDeReplay": replay_time.isoformat(), "runId": os.getenv("GITHUB_RUN_ID"),
              "primeiraExecucao": first,
              "reprocessamento": second, "reservaConcorrenteBloqueada": True, "recebidos": inbox}
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("Caixa de teste confirmou 1 entrega. Reprocessamento confirmou 1 duplicata evitada.")
    return 0


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("sandbox", "production"))
    parser.add_argument("--output", type=Path, default=Path("caixa-de-teste.json"))
    args = parser.parse_args()
    try:
        return sandbox(args.output) if args.mode == "sandbox" else production()
    except (ValueError, KeyError, TypeError, OSError, RuntimeError, subprocess.SubprocessError):
        print("Falha na configuração, no feed ou no registro. Confira os canais e a consulta oficial.")
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
