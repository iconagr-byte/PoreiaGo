"""Frontend nginx must upgrade admin telemetry sockets and forward auth headers."""

from __future__ import annotations

import unittest
from pathlib import Path

NGINX = Path(__file__).resolve().parents[2] / "deploy" / "nginx" / "frontend-shared.inc"


class NginxWsProxyHeaderTests(unittest.TestCase):
    def test_ws_location_forwards_upgrade_and_auth(self):
        text = NGINX.read_text(encoding="utf-8")
        self.assertIn("location /ws/", text)
        self.assertIn("proxy_set_header Upgrade $http_upgrade;", text)
        self.assertIn('proxy_set_header Connection "upgrade";', text)
        self.assertIn("proxy_set_header Authorization $http_authorization;", text)
        self.assertIn("proxy_set_header Cookie $http_cookie;", text)
        self.assertIn(
            "proxy_set_header Sec-WebSocket-Protocol $http_sec_websocket_protocol;",
            text,
        )


if __name__ == "__main__":
    unittest.main()
