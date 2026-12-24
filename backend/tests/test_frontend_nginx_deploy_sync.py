"""Deploy sync for frontend nginx: recreate compose frontend, atomic external repair."""

from __future__ import annotations

import os
import shutil
import stat
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEPLOY_SCRIPT = ROOT / "deploy" / "scripts" / "vm-deploy-all.sh"
SYNC_LIB = ROOT / "deploy" / "scripts" / "frontend-nginx-sync.sh"
NGINX_DIR = ROOT / "deploy" / "nginx"


def _run_bash(script: str, env: dict[str, str] | None = None) -> subprocess.CompletedProcess[str]:
    merged = os.environ.copy()
    if env:
        merged.update(env)
    return subprocess.run(
        ["bash", "-c", script],
        check=False,
        capture_output=True,
        text=True,
        env=merged,
    )


class FrontendNginxDeployContractTests(unittest.TestCase):
    def test_bash_syntax(self):
        for path in (DEPLOY_SCRIPT, SYNC_LIB):
            proc = subprocess.run(["bash", "-n", str(path)], capture_output=True, text=True)
            self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_npm_deploy_recreates_own_compose_frontend(self):
        deploy = DEPLOY_SCRIPT.read_text(encoding="utf-8")
        self.assertIn("frontend-nginx-sync.sh", deploy)
        self.assertIn("is_our_compose_frontend_container", deploy)
        self.assertIn("force-recreate", deploy)
        self.assertIn("Port ${NPM_APP_PORT} held by compose frontend", deploy)
        self.assertIn("recreate_compose_frontend", deploy)
        self.assertIn("up -d --force-recreate --no-deps frontend", deploy)
        # Truly external containers still take the keep-and-repair path.
        self.assertIn("keep existing frontend", deploy)
        self.assertIn("sync_external_frontend_nginx_configs", deploy)

    def test_external_sync_lists_every_required_nginx_file(self):
        lib = SYNC_LIB.read_text(encoding="utf-8")
        for name in (
            "frontend.conf",
            "frontend-shared.inc",
            "security-headers.inc",
            "apex-www-redirect.map",
        ):
            self.assertIn(name, lib)
        self.assertIn("paths_are_same_file", lib)
        self.assertIn("copy_file_if_different", lib)
        self.assertIn("restore_frontend_nginx_state", lib)
        self.assertIn("nginx -t failed after conf sync", lib)


class FrontendNginxSyncHelperTests(unittest.TestCase):
    def test_copy_skips_same_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "frontend.conf"
            src.write_text("same\n", encoding="utf-8")
            proc = _run_bash(
                textwrap.dedent(
                    f"""
                    set -euo pipefail
                    source "{SYNC_LIB}"
                    copy_file_if_different "{src}" "{src}"
                    paths_are_same_file "{src}" "{src}"
                    """
                )
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(src.read_text(encoding="utf-8"), "same\n")

    def test_copy_writes_when_destination_differs(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "src.conf"
            dst = Path(tmp) / "dst.conf"
            src.write_text("new\n", encoding="utf-8")
            dst.write_text("old\n", encoding="utf-8")
            proc = _run_bash(
                textwrap.dedent(
                    f"""
                    set -euo pipefail
                    source "{SYNC_LIB}"
                    copy_file_if_different "{src}" "{dst}"
                    """
                )
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            self.assertEqual(dst.read_text(encoding="utf-8"), "new\n")

    def test_detects_compose_frontend_by_label_and_name(self):
        with tempfile.TemporaryDirectory() as tmp:
            mock_bin = Path(tmp) / "bin"
            mock_bin.mkdir()
            docker = mock_bin / "docker"
            docker.write_text(
                textwrap.dedent(
                    """\
                    #!/usr/bin/env bash
                    set -euo pipefail
                    if [[ "$1" == "inspect" ]]; then
                      fmt=""
                      cid=""
                      while [[ $# -gt 0 ]]; do
                        case "$1" in
                          -f) fmt="$2"; shift 2 ;;
                          inspect) shift ;;
                          *) cid="$1"; shift ;;
                        esac
                      done
                      if [[ "$fmt" == *".Name"* ]]; then
                        if [[ "$cid" == "owncid" ]]; then echo "/aerostride-prod-frontend-1"; else echo "/poreiago-frontend"; fi
                        exit 0
                      fi
                      if [[ "$fmt" == *"com.docker.compose.service"* ]]; then
                        if [[ "$cid" == "owncid" ]]; then echo "frontend"; else echo ""; fi
                        exit 0
                      fi
                      if [[ "$fmt" == *"com.docker.compose.project"* ]]; then
                        if [[ "$cid" == "owncid" ]]; then echo "aerostride-prod"; else echo ""; fi
                        exit 0
                      fi
                    fi
                    exit 1
                    """
                ),
                encoding="utf-8",
            )
            docker.chmod(docker.stat().st_mode | stat.S_IEXEC)
            env = {"PATH": f"{mock_bin}:{os.environ.get('PATH', '')}"}
            own = _run_bash(
                f'set -euo pipefail; source "{SYNC_LIB}"; is_our_compose_frontend_container owncid',
                env=env,
            )
            ext = _run_bash(
                f'set -euo pipefail; source "{SYNC_LIB}"; is_our_compose_frontend_container extcid',
                env=env,
            )
            self.assertEqual(own.returncode, 0, own.stderr)
            self.assertNotEqual(ext.returncode, 0)

    def test_failed_nginx_t_rolls_back_half_synced_external_config(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            nginx_dir = root / "nginx"
            nginx_dir.mkdir()
            for name in (
                "frontend.conf",
                "frontend-shared.inc",
                "security-headers.inc",
                "apex-www-redirect.map",
            ):
                (nginx_dir / name).write_text((NGINX_DIR / name).read_text(encoding="utf-8"), encoding="utf-8")

            container = root / "container"
            container.mkdir()
            (container / "default.conf").write_text("OLD_CONF_NO_HSTS_MAP\n", encoding="utf-8")
            (container / "frontend-shared.inc").write_text("OLD_SHARED\n", encoding="utf-8")
            (container / "apex-www-redirect.map").write_text("OLD_MAP\n", encoding="utf-8")

            mock_bin = root / "bin"
            mock_bin.mkdir()
            docker = mock_bin / "docker"
            docker.write_text(
                textwrap.dedent(
                    f"""\
                    #!/usr/bin/env bash
                    set -euo pipefail
                    CTR="{container}"
                    cmd="$1"; shift
                    if [[ "$cmd" == "cp" ]]; then
                      src="$1"; dst="$2"
                      if [[ "$src" == *:* ]]; then
                        # container → host
                        name="${{src#*:}}"
                        base="$(basename "$name")"
                        cp "$CTR/$base" "$dst"
                        exit 0
                      fi
                      # host → container
                      dest_path="${{dst#*:}}"
                      base="$(basename "$dest_path")"
                      # Simulate a busy bind-mount: frontend.conf / default.conf cannot be replaced.
                      if [[ "$base" == "default.conf" ]]; then
                        exit 1
                      fi
                      cp "$src" "$CTR/$base"
                      exit 0
                    fi
                    if [[ "$cmd" == "exec" ]]; then
                      shift  # cid
                      if [[ "$1" == "nginx" && "$2" == "-t" ]]; then
                        if grep -q 'hsts_header_value' "$CTR/security-headers.inc" 2>/dev/null \\
                          && ! grep -q 'hsts_header_value' "$CTR/default.conf" 2>/dev/null; then
                          echo 'unknown "hsts_header_value" variable' >&2
                          exit 1
                        fi
                        if grep -q 'OLD_SHARED' "$CTR/frontend-shared.inc" 2>/dev/null; then
                          exit 0
                        fi
                        # New shared includes security headers; without matching default.conf this is invalid.
                        if [[ -f "$CTR/security-headers.inc" ]] && grep -q 'OLD_CONF_NO_HSTS_MAP' "$CTR/default.conf"; then
                          echo 'unknown "hsts_header_value" variable' >&2
                          exit 1
                        fi
                        exit 0
                      fi
                      if [[ "$1" == "nginx" && "$2" == "-s" ]]; then
                        exit 0
                      fi
                      if [[ "$1" == "rm" ]]; then
                        rm -f "$CTR/$(basename "$3")"
                        exit 0
                      fi
                    fi
                    exit 1
                    """
                ),
                encoding="utf-8",
            )
            docker.chmod(docker.stat().st_mode | stat.S_IEXEC)
            env = {"PATH": f"{mock_bin}:{os.environ.get('PATH', '')}"}
            proc = _run_bash(
                textwrap.dedent(
                    f"""
                    set -euo pipefail
                    source "{SYNC_LIB}"
                    sync_external_frontend_nginx_configs fakeid "{nginx_dir}" ""
                    """
                ),
                env=env,
            )
            self.assertNotEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertEqual((container / "default.conf").read_text(encoding="utf-8"), "OLD_CONF_NO_HSTS_MAP\n")
            self.assertEqual((container / "frontend-shared.inc").read_text(encoding="utf-8"), "OLD_SHARED\n")
            self.assertFalse((container / "security-headers.inc").exists())
            self.assertIn("restoring previous frontend nginx config", proc.stdout)

    def test_successful_sync_reloads_when_all_files_land(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            nginx_dir = root / "nginx"
            nginx_dir.mkdir()
            for name in (
                "frontend.conf",
                "frontend-shared.inc",
                "security-headers.inc",
                "apex-www-redirect.map",
            ):
                (nginx_dir / name).write_text((NGINX_DIR / name).read_text(encoding="utf-8"), encoding="utf-8")

            container = root / "container"
            container.mkdir()
            (container / "default.conf").write_text("OLD\n", encoding="utf-8")
            reloaded = root / "reloaded"
            mock_bin = root / "bin"
            mock_bin.mkdir()
            docker = mock_bin / "docker"
            docker.write_text(
                textwrap.dedent(
                    f"""\
                    #!/usr/bin/env bash
                    set -euo pipefail
                    CTR="{container}"
                    RELOADED="{reloaded}"
                    cmd="$1"; shift
                    if [[ "$cmd" == "cp" ]]; then
                      src="$1"; dst="$2"
                      if [[ "$src" == *:* ]]; then
                        name="${{src#*:}}"
                        base="$(basename "$name")"
                        [[ -f "$CTR/$base" ]] || exit 1
                        cp "$CTR/$base" "$dst"
                        exit 0
                      fi
                      dest_path="${{dst#*:}}"
                      cp "$src" "$CTR/$(basename "$dest_path")"
                      exit 0
                    fi
                    if [[ "$cmd" == "exec" ]]; then
                      shift
                      if [[ "$1" == "nginx" && "$2" == "-t" ]]; then
                        grep -q 'hsts_header_value' "$CTR/default.conf"
                        grep -q 'hsts_header_value' "$CTR/security-headers.inc"
                        exit 0
                      fi
                      if [[ "$1" == "nginx" && "$2" == "-s" ]]; then
                        echo reloaded > "$RELOADED"
                        exit 0
                      fi
                    fi
                    exit 1
                    """
                ),
                encoding="utf-8",
            )
            docker.chmod(docker.stat().st_mode | stat.S_IEXEC)
            env = {"PATH": f"{mock_bin}:{os.environ.get('PATH', '')}"}
            proc = _run_bash(
                f'set -euo pipefail; source "{SYNC_LIB}"; sync_external_frontend_nginx_configs fakeid "{nginx_dir}" ""',
                env=env,
            )
            self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
            self.assertTrue(reloaded.exists())
            self.assertIn("hsts_header_value", (container / "default.conf").read_text(encoding="utf-8"))
            self.assertTrue((container / "security-headers.inc").exists())


class NginxFrontendConfigSyntaxTests(unittest.TestCase):
    def test_nginx_t_accepts_https_hsts_frontend_config(self):
        nginx = shutil.which("nginx")
        if not nginx:
            self.skipTest("nginx is not installed")
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            confd = tmp_path / "conf.d"
            confd.mkdir()
            html = tmp_path / "html"
            html.mkdir()
            (html / "index.html").write_text("<html><title>PoreiaGo</title></html>", encoding="utf-8")
            for name in (
                "frontend.conf",
                "frontend-shared.inc",
                "security-headers.inc",
                "apex-www-redirect.map",
            ):
                text = (NGINX_DIR / name).read_text(encoding="utf-8")
                text = text.replace("/etc/nginx/conf.d/", str(confd) + "/")
                text = text.replace("/usr/share/nginx/html", str(html))
                text = text.replace("listen 80 default_server;", "listen 18080 default_server;")
                dest_name = "default.conf" if name == "frontend.conf" else name
                (confd / dest_name).write_text(text, encoding="utf-8")
            main = tmp_path / "nginx.conf"
            main.write_text(
                textwrap.dedent(
                    f"""
                    worker_processes 1;
                    pid {tmp_path}/nginx.pid;
                    error_log {tmp_path}/error.log;
                    events {{}}
                    http {{
                        access_log off;
                        client_body_temp_path {tmp_path}/body;
                        proxy_temp_path {tmp_path}/proxy;
                        fastcgi_temp_path {tmp_path}/fastcgi;
                        uwsgi_temp_path {tmp_path}/uwsgi;
                        scgi_temp_path {tmp_path}/scgi;
                        include {confd}/default.conf;
                    }}
                    """
                ),
                encoding="utf-8",
            )
            proc = subprocess.run(
                [nginx, "-t", "-c", str(main), "-p", str(tmp_path)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr + proc.stdout)


if __name__ == "__main__":
    unittest.main()
