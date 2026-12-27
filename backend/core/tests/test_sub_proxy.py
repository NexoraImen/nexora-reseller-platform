import base64
import json
import uuid
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import unquote

import httpx
from django.test import RequestFactory, SimpleTestCase, override_settings

from core import sub_proxy


def _make_vmess(payload: dict) -> str:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return "vmess://" + base64.b64encode(raw).decode("ascii")


def _parse_vmess(uri: str) -> dict:
    assert uri.startswith("vmess://")
    raw = base64.b64decode(uri[8:])
    return json.loads(raw.decode("utf-8"))


class SubProxyRewriterTests(SimpleTestCase):
    def test_base64_uri_list_rewriting_preserves_transport_and_strips_upstream_identity(self):
        vless_base = (
            "vless://11111111-2222-3333-4444-555555555555@de1.edge.example:443"
            "?encryption=none&security=reality&sni=cdn.example.com&fp=chrome&pbk=PUBKEY123&sid=abcd"
        )
        trojan_base = "trojan://SuperSecretPass@nl1.edge.example:8443?security=tls&sni=nl1.edge.example&type=ws&path=%2Fws"
        ss_base = "ss://YWVzLTI1Ni1nY206c2VjcmV0@tr1.edge.example:9000"
        hy2_base = "hysteria2://hy2pass@fi1.edge.example:443?insecure=0&sni=fi1.edge.example"
        tuic_base = "tuic://aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:tuicpass@fr1.edge.example:443?congestion_control=bbr&alpn=h3"
        vmess_payload = {
            "v": "2",
            "ps": "seller7_ali99 - Germany 🇩🇪 (Connectix)",
            "add": "de2.edge.example",
            "port": "443",
            "id": "99999999-8888-7777-6666-555555555555",
            "aid": "0",
            "net": "ws",
            "type": "none",
            "host": "ws.edge.example",
            "path": "/vmess",
            "tls": "tls",
            "sni": "ws.edge.example",
        }
        lines = [
            f"{vless_base}#Nexora_seller7_ali99%20-%20Germany%20%F0%9F%87%A9%F0%9F%87%AA",
            _make_vmess(vmess_payload),
            f"{trojan_base}#Connectix_seller7_ali99%20|%20Netherlands%20NL",
            f"{ss_base}#NEXORA%20Turkey%2001",
            f"{hy2_base}#seller7%20Finland%20HY2",
            f"{tuic_base}#nexora",
        ]
        raw_b64 = base64.b64encode("\n".join(lines).encode("utf-8"))
        strip_terms = sub_proxy.build_strip_terms("seller7_ali99")

        rewritten_bytes = sub_proxy.rewrite_subscription_body(
            raw_b64,
            brand="ParsNet VIP",
            strip_terms=strip_terms,
        )
        decoded_lines = base64.b64decode(rewritten_bytes).decode("utf-8").splitlines()
        self.assertEqual(len(decoded_lines), 6)

        # 1. VLESS: transport byte-for-byte intact, remark branded and scrubbed
        self.assertTrue(decoded_lines[0].startswith(vless_base + "#"))
        vless_frag = unquote(decoded_lines[0].split("#", 1)[1])
        self.assertEqual(vless_frag, "ParsNet VIP | Germany 🇩🇪")
        self.assertNotIn("nexora", vless_frag.lower())
        self.assertNotIn("ali99", vless_frag.lower())

        # 2. VMESS: all transport fields untouched, ps cleaned & branded
        vmess_out = _parse_vmess(decoded_lines[1])
        self.assertEqual(vmess_out["ps"], "ParsNet VIP | Germany 🇩🇪")
        for key in ("v", "add", "port", "id", "aid", "net", "type", "host", "path", "tls", "sni"):
            self.assertEqual(vmess_out[key], vmess_payload[key])

        # 3. Trojan: transport intact, seller prefix & connectix stripped
        self.assertTrue(decoded_lines[2].startswith(trojan_base + "#"))
        trojan_frag = unquote(decoded_lines[2].split("#", 1)[1])
        self.assertEqual(trojan_frag, "ParsNet VIP | Netherlands NL")
        self.assertNotIn("connectix", trojan_frag.lower())
        self.assertNotIn("seller7", trojan_frag.lower())

        # 4. Shadowsocks
        self.assertTrue(decoded_lines[3].startswith(ss_base + "#"))
        self.assertEqual(unquote(decoded_lines[3].split("#", 1)[1]), "ParsNet VIP | Turkey 01")

        # 5. Hysteria2
        self.assertTrue(decoded_lines[4].startswith(hy2_base + "#"))
        self.assertEqual(unquote(decoded_lines[4].split("#", 1)[1]), "ParsNet VIP | Finland HY2")

        # 6. TUIC with only upstream brand left -> clean brand alone
        self.assertTrue(decoded_lines[5].startswith(tuic_base + "#"))
        self.assertEqual(unquote(decoded_lines[5].split("#", 1)[1]), "ParsNet VIP")

    def test_plaintext_uri_list_rewriting(self):
        vless_base = "vless://uuid-1@host.example:443?security=tls&sni=host.example"
        hy2_base = "hy2://pass@host2.example:443?sni=host2.example"
        raw = f"{vless_base}#Connectix%20DE-1\n{hy2_base}#Nexora%20FR-2\n".encode("utf-8")

        out = sub_proxy.rewrite_subscription_body(raw, brand="SkyTunnel", strip_terms=["nexora", "connectix"])
        text = out.decode("utf-8")
        self.assertTrue(text.endswith("\n"))
        lines = text.splitlines()
        self.assertEqual(len(lines), 2)
        self.assertTrue(lines[0].startswith(vless_base + "#"))
        self.assertEqual(unquote(lines[0].split("#", 1)[1]), "SkyTunnel | DE-1")
        self.assertTrue(lines[1].startswith(hy2_base + "#"))
        self.assertEqual(unquote(lines[1].split("#", 1)[1]), "SkyTunnel | FR-2")

    def test_singbox_json_tag_rewriting_preserves_selector_and_route_references(self):
        singbox_cfg = {
            "log": {"level": "info"},
            "outbounds": [
                {
                    "type": "selector",
                    "tag": "Nexora Proxy",
                    "outbounds": ["Auto", "nexora_usr - DE", "Connectix - DE", "direct"],
                    "default": "nexora_usr - DE",
                },
                {
                    "type": "urltest",
                    "tag": "Auto",
                    "outbounds": ["nexora_usr - DE", "Connectix - DE"],
                },
                {
                    "type": "vless",
                    "tag": "nexora_usr - DE",
                    "server": "de1.example.com",
                    "server_port": 443,
                    "uuid": "11111111-1111-1111-1111-111111111111",
                },
                {
                    "type": "trojan",
                    "tag": "Connectix - DE",
                    "server": "de2.example.com",
                    "server_port": 443,
                    "password": "secret",
                },
                {"type": "direct", "tag": "direct"},
                {"type": "block", "tag": "block"},
            ],
            "route": {
                "final": "Nexora Proxy",
                "rules": [{"protocol": "dns", "outbound": "direct"}],
            },
        }
        raw = json.dumps(singbox_cfg).encode("utf-8")
        out = sub_proxy.rewrite_subscription_body(
            raw,
            brand="Atlas",
            strip_terms=sub_proxy.build_strip_terms("nexora_usr"),
        )
        parsed = json.loads(out.decode("utf-8"))
        outbounds_by_type = {ob["type"]: ob for ob in parsed["outbounds"]}
        all_tags = {ob["tag"] for ob in parsed["outbounds"]}

        # Every proxy tag must be unique and scrubbed
        vless_tag = outbounds_by_type["vless"]["tag"]
        trojan_tag = outbounds_by_type["trojan"]["tag"]
        selector = outbounds_by_type["selector"]
        urltest = outbounds_by_type["urltest"]

        self.assertEqual(vless_tag, "Atlas | DE")
        self.assertEqual(trojan_tag, "Atlas | DE #2")
        self.assertEqual(selector["tag"], "Atlas | Proxy")
        self.assertEqual(urltest["tag"], "Auto")

        # Selector, urltest, default, and route.final must reference exact updated tags
        self.assertEqual(selector["outbounds"], ["Auto", vless_tag, trojan_tag, "direct"])
        self.assertEqual(selector["default"], vless_tag)
        self.assertEqual(urltest["outbounds"], [vless_tag, trojan_tag])
        self.assertEqual(parsed["route"]["final"], selector["tag"])
        for ref in (
            selector["outbounds"] + urltest["outbounds"] + [selector["default"], parsed["route"]["final"]]
        ):
            self.assertIn(ref, all_tags)

        # Transport fields stay untouched
        self.assertEqual(outbounds_by_type["vless"]["server"], "de1.example.com")
        self.assertEqual(outbounds_by_type["vless"]["uuid"], "11111111-1111-1111-1111-111111111111")
        self.assertEqual(outbounds_by_type["trojan"]["password"], "secret")

    def test_unknown_and_binary_body_returned_untouched(self):
        binary = b"\x00\xff\xfe\x80random-binary-payload"
        self.assertEqual(
            sub_proxy.rewrite_subscription_body(binary, brand="Brand", strip_terms=["nexora"]),
            binary,
        )
        plain_unknown = b"proxies:\n  - name: custom\n"
        self.assertEqual(
            sub_proxy.rewrite_subscription_body(plain_unknown, brand="Brand", strip_terms=["nexora"]),
            plain_unknown,
        )

    def test_proxy_response_headers_white_label_and_strip_upstream_urls(self):
        upstream_headers = {
            "Profile-Title": "base64:Q29ubmVjdGl4",
            "Subscription-Userinfo": "upload=1024; download=2048; total=10737418240; expire=1799999999",
            "Profile-Update-Interval": "12",
            "Support-Url": "https://t.me/connectix_support",
            "Profile-Web-Page-Url": "https://panel.connectix.vip/help",
        }
        headers = sub_proxy.build_proxy_response_headers(
            upstream_headers,
            brand="موج نت",
            support_username="@moj_support",
        )
        self.assertEqual(
            headers["profile-title"],
            "base64:" + base64.b64encode("موج نت".encode("utf-8")).decode("ascii"),
        )
        self.assertEqual(
            headers["subscription-userinfo"],
            "upload=1024; download=2048; total=10737418240; expire=1799999999",
        )
        self.assertEqual(headers["profile-update-interval"], "12")
        self.assertEqual(headers["support-url"], "https://t.me/moj_support")
        self.assertNotIn("profile-web-page-url", headers)
        self.assertEqual(headers["Cache-Control"], "no-store, no-cache")

        # Without support_username, upstream support-url must be stripped completely
        headers_no_support = sub_proxy.build_proxy_response_headers(
            upstream_headers,
            brand="Atlas",
            support_username="",
        )
        self.assertNotIn("support-url", headers_no_support)
        self.assertNotIn("profile-web-page-url", headers_no_support)

    def test_ssrf_url_validation_rejects_internal_and_non_http_targets(self):
        unsafe_urls = [
            "",
            "file:///etc/passwd",
            "ftp://example.com/sub",
            "javascript:alert(1)",
            "http://127.0.0.1/sub",
            "https://127.0.0.1:8000/api",
            "http://[::1]/sub",
            "http://[::ffff:127.0.0.1]/sub",
            "http://10.0.0.1/sub",
            "http://172.16.0.5/sub",
            "http://192.168.1.1/admin",
            "http://169.254.169.254/latest/meta-data/",
            "http://0.0.0.0/sub",
            "http://localhost/sub",
            "https://api.localhost/sub",
            "https://panel.local/sub",
            "https://service.internal/sub",
            "http://db:5432/",
            "http://app:8000/health/ready",
        ]
        for url in unsafe_urls:
            self.assertFalse(
                sub_proxy.is_safe_upstream_url(url), f"Expected unsafe URL to be rejected: {url}"
            )

        with patch("core.sub_proxy.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("93.184.216.34", 0))]):
            self.assertTrue(sub_proxy.is_safe_upstream_url("https://sub.provider.example/v/token123"))

        # DNS resolving to private IP must also be rejected
        with patch("core.sub_proxy.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("10.0.0.8", 0))]):
            self.assertFalse(sub_proxy.is_safe_upstream_url("https://rebind.attacker.example/sub"))

    def test_effective_brand_and_white_label_base_url_resolution(self):
        direct_reseller = SimpleNamespace(
            subscription_brand="", is_direct_admin=True, name="فروش مستقیم مدیر"
        )
        self.assertEqual(sub_proxy.effective_brand_for_reseller(direct_reseller), "VIP")

        branded_reseller = SimpleNamespace(
            subscription_brand="ParsVIP", is_direct_admin=False, name="نماینده الف"
        )
        self.assertEqual(sub_proxy.effective_brand_for_reseller(branded_reseller), "ParsVIP")

        dirty_name_reseller = SimpleNamespace(
            subscription_brand="", is_direct_admin=False, name="Nexora Connectix Alpha"
        )
        self.assertEqual(sub_proxy.effective_brand_for_reseller(dirty_name_reseller), "Alpha")

        only_dirty_reseller = SimpleNamespace(subscription_brand="", is_direct_admin=False, name="Nexora")
        self.assertEqual(sub_proxy.effective_brand_for_reseller(only_dirty_reseller), "VIP")

        with override_settings(NEXORA_DOMAIN="", NEXORA_SUB_DOMAIN=""):
            self.assertEqual(sub_proxy.get_white_label_base_url(), "")
        with override_settings(NEXORA_DOMAIN="panel.example.org", NEXORA_SUB_DOMAIN=""):
            self.assertEqual(sub_proxy.get_white_label_base_url(), "https://panel.example.org")
        with override_settings(NEXORA_DOMAIN="panel.example.org", NEXORA_SUB_DOMAIN="sub.example.org"):
            self.assertEqual(sub_proxy.get_white_label_base_url(), "https://sub.example.org")

    def test_white_label_subscription_view_proxies_and_rewrites(self):
        factory = RequestFactory()
        fake_reseller = SimpleNamespace(
            id=uuid.uuid4(),
            status="active",
            name="نماینده برلیان",
            subscription_brand="BrillianNet",
            is_direct_admin=False,
        )
        fake_customer = SimpleNamespace(
            id=uuid.uuid4(),
            reseller_id=fake_reseller.id,
            reseller=fake_reseller,
            status="active",
            connectix_client_id=uuid.uuid4(),
            connectix_username="seller9_reza",
            subscription_token="tok_valid_1234567890",
            upstream_subscription_url="https://sub.upstream.example/v/raw",
        )
        upstream_uri = "vless://11111111-2222-3333-4444-555555555555@de.edge.example:443?security=tls#seller9_reza%20-%20DE"
        upstream_b64 = base64.b64encode(upstream_uri.encode("utf-8"))
        upstream_resp = httpx.Response(
            200,
            content=upstream_b64,
            headers={
                "content-type": "text/plain; charset=utf-8",
                "subscription-userinfo": "upload=1; download=2; total=100; expire=1900000000",
                "profile-title": "base64:TmV4b3Jh",
                "support-url": "https://t.me/connectix_official",
            },
        )

        # POST must return 405
        post_resp = sub_proxy.white_label_subscription(
            factory.post("/sub/tok_valid_1234567890"), "tok_valid_1234567890"
        )
        self.assertEqual(post_resp.status_code, 405)

        # Unknown token returns 404
        with patch.object(sub_proxy, "_lookup_customer_by_token", return_value=None):
            not_found = sub_proxy.white_label_subscription(factory.get("/sub/missing"), "missing")
        self.assertEqual(not_found.status_code, 404)

        # Active customer proxies and rewrites cleanly
        with (
            patch.object(sub_proxy, "_lookup_customer_by_token", return_value=fake_customer),
            patch.object(sub_proxy, "_lookup_support_username", return_value="brillian_help"),
            patch.object(
                sub_proxy,
                "_lookup_global_subscription_filter",
                return_value=sub_proxy.sub_filter.default_subscription_filter(),
            ),
            patch.object(sub_proxy, "is_safe_upstream_url", return_value=True),
            patch.object(sub_proxy, "_fetch_upstream_subscription", return_value=upstream_resp),
        ):
            req = factory.get("/sub/tok_valid_1234567890", HTTP_USER_AGENT="v2rayNG/1.8.23")
            resp = sub_proxy.white_label_subscription(req, "tok_valid_1234567890")

        self.assertEqual(resp.status_code, 200)
        decoded = base64.b64decode(resp.content).decode("utf-8")
        self.assertEqual(
            unquote(decoded.split("#", 1)[1]),
            "BrillianNet | DE",
        )
        self.assertEqual(
            resp["profile-title"],
            "base64:" + base64.b64encode(b"BrillianNet").decode("ascii"),
        )
        self.assertEqual(resp["subscription-userinfo"], "upload=1; download=2; total=100; expire=1900000000")
        self.assertEqual(resp["support-url"], "https://t.me/brillian_help")
        self.assertNotIn("profile-web-page-url", resp)


class SubPageContentNegotiationTests(SimpleTestCase):
    def _make_customer(self, *, brand="AtlasNet", template="solar-ring"):
        reseller = SimpleNamespace(
            id=uuid.uuid4(),
            name="Nexora Partner",
            status="active",
            subscription_brand=brand,
            subscription_template=template,
            is_direct_admin=False,
        )
        return SimpleNamespace(
            id=uuid.uuid4(),
            reseller_id=reseller.id,
            reseller=reseller,
            status="active",
            connectix_client_id=uuid.uuid4(),
            connectix_username="seller4_user1",
            subscription_token="tok_browser_test_999",
            upstream_subscription_url="https://sub.upstream.example/raw/abc",
        )

    def test_vpn_clients_curl_and_raw_query_always_receive_raw_config(self):
        factory = RequestFactory()
        customer = self._make_customer()
        upstream_uri = (
            "vless://11111111-2222-3333-4444-555555555555@de.edge.example:443?security=tls#Nexora%20DE"
        )
        upstream_b64 = base64.b64encode(upstream_uri.encode("utf-8"))
        upstream_resp = httpx.Response(
            200,
            content=upstream_b64,
            headers={
                "content-type": "text/plain; charset=utf-8",
                "subscription-userinfo": "upload=10; download=20; total=1000; expire=1900000000",
                "profile-update-interval": "12",
            },
        )
        vpn_uas = [
            "v2rayNG/1.8.23",
            "v2rayN/6.45",
            "HiddifyNext/2.3.1",
            "Happ/2.1.0",
            "Streisand/1.6.48",
            "Shadowrocket/2142 CFNetwork/1496.0.7",
            "sing-box/1.10.0",
            "ClashMeta/1.18.0",
            "NekoBox/1.3.1",
            "curl/8.7.1",
        ]
        with (
            patch.object(sub_proxy, "_lookup_customer_by_token", return_value=customer),
            patch.object(sub_proxy, "_lookup_support_username", return_value="atlas_help"),
            patch.object(
                sub_proxy,
                "_lookup_global_subscription_filter",
                return_value=sub_proxy.sub_filter.default_subscription_filter(),
            ),
            patch.object(sub_proxy, "is_safe_upstream_url", return_value=True),
            patch.object(sub_proxy, "_fetch_upstream_subscription", return_value=upstream_resp),
        ):
            for ua in vpn_uas:
                req = factory.get(
                    "/sub/tok_browser_test_999",
                    HTTP_USER_AGENT=ua,
                    HTTP_ACCEPT="text/html,application/xhtml+xml,*/*;q=0.8",
                )
                resp = sub_proxy.white_label_subscription(req, "tok_browser_test_999")
                self.assertEqual(resp.status_code, 200, msg=f"Failed for UA={ua}")
                self.assertNotIn("text/html", resp["Content-Type"], msg=f"Got HTML for UA={ua}")
                self.assertEqual(resp["profile-update-interval"], "12")
                decoded = base64.b64decode(resp.content).decode("utf-8")
                self.assertIn("AtlasNet", unquote(decoded))

            # Explicit ?raw=1 overrides Safari browser headers
            raw_browser_req = factory.get(
                "/sub/tok_browser_test_999?raw=1",
                HTTP_USER_AGENT="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
                HTTP_ACCEPT="text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            )
            raw_resp = sub_proxy.white_label_subscription(raw_browser_req, "tok_browser_test_999")
            self.assertEqual(raw_resp.status_code, 200)
            self.assertNotIn("text/html", raw_resp["Content-Type"])

            # Ambiguous Accept: */* defaults safely to raw
            ambiguous_req = factory.get(
                "/sub/tok_browser_test_999",
                HTTP_USER_AGENT="Mozilla/5.0",
                HTTP_ACCEPT="*/*",
            )
            amb_resp = sub_proxy.white_label_subscription(ambiguous_req, "tok_browser_test_999")
            self.assertEqual(amb_resp.status_code, 200)
            self.assertNotIn("text/html", amb_resp["Content-Type"])

    @override_settings(NEXORA_SUB_DOMAIN="sub.atlas.example", NEXORA_DOMAIN="panel.nexora.example")
    def test_browser_html_response_uses_reseller_brand_and_template_without_leakage(self):
        factory = RequestFactory()
        customer = self._make_customer(brand="AtlasNet VIP", template="porcelain-prism")
        live_details = {
            "id": str(customer.connectix_client_id),
            "username": "seller4_user1",
            "is_active": True,
            "is_activated": True,
            "is_expired": False,
            "count_of_devices": 3,
            "expire_date": "2030-01-15T12:00:00+00:00",
            "active_plan": {
                "title": "Nexora 50GB Monthly",
                "used_traffic": 12.5,
                "traffic_amount": 50.0,
                "activated_at": "2026-12-01T10:00:00+00:00",
                "expire_date": "2030-01-15T12:00:00+00:00",
            },
        }
        req = factory.get(
            "/sub/tok_browser_test_999",
            HTTP_USER_AGENT="Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
            HTTP_ACCEPT="text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        )
        with (
            patch.object(sub_proxy, "_lookup_customer_by_token", return_value=customer),
            patch.object(sub_proxy, "_lookup_support_username", return_value="@atlas_support"),
            patch.object(sub_proxy.cx, "show_client", return_value=live_details),
        ):
            resp = sub_proxy.white_label_subscription(req, "tok_browser_test_999")

        self.assertEqual(resp.status_code, 200)
        self.assertIn("text/html", resp["Content-Type"])
        self.assertEqual(resp["X-Robots-Tag"], "noindex, nofollow, noarchive")
        body = resp.content.decode("utf-8")
        self.assertIn("AtlasNet VIP", body)
        self.assertIn("porcelain-prism", body)
        self.assertIn("https://sub.atlas.example/sub/tok_browser_test_999", body)
        self.assertIn("atlas_support", body)
        self.assertNotIn("nexora", body.lower())
        self.assertNotIn("connectix", body.lower())
        self.assertNotIn("seller4_user1", body)
        self.assertNotIn("sub.upstream.example", body)

    def test_missing_telemetry_never_fabricates_fake_values(self):
        factory = RequestFactory()
        customer = self._make_customer(brand="QuietNet", template="cyber-tunnel")
        req = factory.get("/sub/tok_browser_test_999")
        with patch.object(sub_proxy, "_lookup_support_username", return_value=""):
            payload = sub_proxy.build_subscription_page_payload(
                req,
                customer,
                "tok_browser_test_999",
                details=None,
                userinfo_header="",
            )
        self.assertEqual(payload["status"], "unavailable")
        self.assertIsNone(payload["traffic"]["used_gb"])
        self.assertIsNone(payload["traffic"]["total_gb"])
        self.assertIsNone(payload["traffic"]["remaining_gb"])
        self.assertIsNone(payload["time"]["expire_at"])
        self.assertIsNone(payload["time"]["days_remaining"])
        self.assertIsNone(payload["plan"]["title"])
        self.assertIsNone(payload["plan"]["count_of_devices"])
        self.assertEqual(payload["support_username"], "")
        self.assertTrue(payload["qr_svg_data_uri"].startswith("data:image/svg+xml"))

    def test_status_precedence_rules(self):
        factory = RequestFactory()
        customer = self._make_customer()
        req = factory.get("/sub/tok_browser_test_999")
        with patch.object(sub_proxy, "_lookup_support_username", return_value=""):
            # 1. Expired/disabled wins over ready
            expired = sub_proxy.build_subscription_page_payload(
                req,
                customer,
                "tok_browser_test_999",
                details={"is_active": False, "is_activated": False, "is_expired": False},
            )
            self.assertEqual(expired["status"], "expired")

            # 2. Awaiting first connection -> ready
            ready = sub_proxy.build_subscription_page_payload(
                req,
                customer,
                "tok_browser_test_999",
                details={
                    "is_active": True,
                    "is_activated": False,
                    "is_expired": False,
                    "active_plan": {"title": "30GB", "used_traffic": 0, "traffic_amount": 30},
                },
            )
            self.assertEqual(ready["status"], "ready")

            # 3. Low remaining traffic (<= 20%) -> warning
            warn = sub_proxy.build_subscription_page_payload(
                req,
                customer,
                "tok_browser_test_999",
                details={
                    "is_active": True,
                    "is_activated": True,
                    "is_expired": False,
                    "expire_date": "2030-06-01T00:00:00+00:00",
                    "active_plan": {"title": "50GB", "used_traffic": 42, "traffic_amount": 50},
                },
            )
            self.assertEqual(warn["status"], "warning")

    def test_serve_subscription_asset_blocks_path_traversal(self):
        factory = RequestFactory()
        resp = sub_proxy.serve_subscription_asset(factory.get("/sub-assets/../index.html"), "../index.html")
        self.assertEqual(resp.status_code, 404)
        resp2 = sub_proxy.serve_subscription_asset(
            factory.get("/sub-assets/..\\settings.py"), "..\\settings.py"
        )
        self.assertEqual(resp2.status_code, 404)
