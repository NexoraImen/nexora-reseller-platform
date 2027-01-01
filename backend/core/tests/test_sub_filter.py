import base64
import json
import uuid
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import unquote

import httpx
from django.test import RequestFactory, SimpleTestCase, override_settings

from core import sub_filter, sub_proxy


def _sample_uri_lines() -> list[str]:
    vmess_it = base64.b64encode(
        json.dumps(
            {
                "v": "2",
                "ps": "🇮🇹 Milan Fast",
                "add": "198.51.100.21",
                "port": "443",
                "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            }
        ).encode("utf-8")
    ).decode("ascii")
    return [
        "vless://11111111-1111-1111-1111-111111111111@de1.edge.example:443?security=reality#Nexora%20%F0%9F%87%A9%F0%9F%87%AA%20Frankfurt%2001",
        "hysteria2://secret-hy2-pass@de2.edge.example:8443?sni=de2.edge.example#DE%20Gaming%20Hy2",
        f"vmess://{vmess_it}",
        "trojan://secret-tr-pass@tr1.edge.example:443?security=tls#%F0%9F%87%B9%F0%9F%87%B7%20Istanbul%2001",
        "vless://22222222-2222-2222-2222-222222222222@us1.edge.example:443?security=tls#US%20New%20York%20VIP",
        "vless://33333333-3333-3333-3333-333333333333@nl1.edge.example:443?security=tls#%D9%87%D9%84%D9%86%D8%AF%20Amsterdam",
    ]


class SubscriptionFilterUnitTests(SimpleTestCase):
    def setUp(self):
        sub_filter.clear_health_cache()

    def test_country_detection_flags_cities_iso_and_persian(self):
        self.assertEqual(sub_filter.detect_country("🇩🇪 Frankfurt 01").code, "DE")
        self.assertEqual(sub_filter.detect_country("آلمان اختصاصی").code, "DE")
        self.assertEqual(sub_filter.detect_country("Milan VIP").code, "IT")
        self.assertEqual(sub_filter.detect_country("ایتالیا سریع").code, "IT")
        self.assertEqual(sub_filter.detect_country("هلند 2").code, "NL")
        self.assertEqual(sub_filter.detect_country("UK London").code, "GB")
        self.assertEqual(sub_filter.detect_country("TR Istanbul").code, "TR")
        self.assertEqual(sub_filter.detect_country("Unknown Custom Edge").code, "OTHER")

    def test_allowlist_germany_and_italy_with_priority_order(self):
        lines = _sample_uri_lines()
        cfg = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "allow",
                "countries": ["DE", "IT"],
                "country_order": ["IT", "DE"],
            }
        )
        filtered, fail_safe = sub_filter.apply_filter_to_uri_lines(lines, cfg)
        self.assertFalse(fail_safe)
        self.assertEqual(len(filtered), 3)
        # IT must come first because of country_order
        metas = [sub_filter.extract_uri_node_meta(line) for line in filtered]
        self.assertEqual([m["country"] for m in metas if m], ["IT", "DE", "DE"])

    def test_blocklist_and_protocol_and_keywords_and_max_nodes(self):
        lines = _sample_uri_lines()
        cfg = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "block",
                "countries": ["TR", "US"],
                "protocols": ["vless", "hy2"],
                "exclude_keywords": ["Amsterdam"],
                "max_nodes": 1,
            }
        )
        filtered, fail_safe = sub_filter.apply_filter_to_uri_lines(lines, cfg)
        self.assertFalse(fail_safe)
        self.assertEqual(len(filtered), 1)
        meta = sub_filter.extract_uri_node_meta(filtered[0])
        self.assertIsNotNone(meta)
        self.assertEqual(meta["country"], "DE")
        self.assertEqual(meta["protocol"], "vless")

    def test_include_keywords_matches_remark(self):
        lines = _sample_uri_lines()
        cfg = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "all",
                "include_keywords": ["Gaming"],
            }
        )
        filtered, fail_safe = sub_filter.apply_filter_to_uri_lines(lines, cfg)
        self.assertFalse(fail_safe)
        self.assertEqual(len(filtered), 1)
        self.assertIn("hysteria2://", filtered[0])

    def test_failsafe_never_returns_zero_nodes(self):
        lines = _sample_uri_lines()
        cfg = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "allow",
                "countries": ["JP"],  # not present in sample
            }
        )
        filtered, fail_safe = sub_filter.apply_filter_to_uri_lines(lines, cfg)
        self.assertTrue(fail_safe)
        self.assertEqual(len(filtered), len(lines))

    def test_only_healthy_drops_offline_nodes_using_probe(self):
        lines = _sample_uri_lines()[:3]

        def fake_probe(targets, *, force_refresh=False):
            return {
                ("de1.edge.example", 443): {"healthy": True, "latency_ms": 42},
                ("de2.edge.example", 8443): {"healthy": False, "latency_ms": None},
                ("198.51.100.21", 443): {"healthy": True, "latency_ms": 58},
            }

        cfg = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "all",
                "only_healthy": True,
            }
        )
        with patch.object(sub_filter, "probe_nodes_health", side_effect=fake_probe):
            filtered, fail_safe = sub_filter.apply_filter_to_uri_lines(lines, cfg)

        self.assertFalse(fail_safe)
        self.assertEqual(len(filtered), 2)
        self.assertTrue(all("de2.edge.example" not in line for line in filtered))

    def test_ssrf_probe_guard_blocks_private_and_internal_hosts(self):
        blocked = [
            "",
            "localhost",
            "127.0.0.1",
            "::1",
            "10.0.0.5",
            "172.16.0.9",
            "192.168.1.1",
            "169.254.169.254",
            "db",
            "app",
            "service.internal",
            "panel.local",
        ]
        for host in blocked:
            self.assertFalse(sub_filter.is_public_probe_host(host), f"Expected blocked host: {host}")

        with patch("core.sub_filter.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("93.184.216.34", 0))]):
            self.assertTrue(sub_filter.is_public_probe_host("de1.edge.example"))

        with patch("core.sub_filter.socket.getaddrinfo", return_value=[(2, 1, 6, "", ("127.0.0.1", 0))]):
            self.assertFalse(sub_filter.is_public_probe_host("rebind.attacker.example"))

    def test_singbox_filtering_prunes_selector_and_urltest_and_updates_default(self):
        cfg = {
            "outbounds": [
                {
                    "type": "selector",
                    "tag": "Proxy",
                    "outbounds": ["Auto", "Atlas | TR", "Atlas | DE", "Atlas | IT", "direct"],
                    "default": "Atlas | TR",
                },
                {
                    "type": "urltest",
                    "tag": "Auto",
                    "outbounds": ["Atlas | TR", "Atlas | DE", "Atlas | IT"],
                },
                {
                    "type": "vless",
                    "tag": "Atlas | TR",
                    "server": "tr.edge.example",
                    "server_port": 443,
                    "uuid": "11111111-1111-1111-1111-111111111111",
                },
                {
                    "type": "vless",
                    "tag": "Atlas | DE",
                    "server": "de.edge.example",
                    "server_port": 443,
                    "uuid": "22222222-2222-2222-2222-222222222222",
                },
                {
                    "type": "trojan",
                    "tag": "Atlas | IT",
                    "server": "it.edge.example",
                    "server_port": 443,
                    "password": "secret",
                },
                {"type": "direct", "tag": "direct"},
                {"type": "block", "tag": "block"},
            ]
        }
        flt = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "allow",
                "countries": ["DE", "IT"],
                "country_order": ["IT", "DE"],
            }
        )
        out, fail_safe = sub_filter.apply_filter_to_singbox_config(cfg, flt)
        self.assertFalse(fail_safe)
        tags = [ob["tag"] for ob in out["outbounds"]]
        self.assertNotIn("Atlas | TR", tags)
        self.assertIn("Atlas | IT", tags)
        self.assertIn("Atlas | DE", tags)
        self.assertIn("direct", tags)
        self.assertIn("block", tags)

        selector = next(ob for ob in out["outbounds"] if ob["type"] == "selector")
        urltest = next(ob for ob in out["outbounds"] if ob["type"] == "urltest")
        self.assertEqual(selector["outbounds"], ["Auto", "Atlas | IT", "Atlas | DE", "direct"])
        self.assertEqual(selector["default"], "Auto")
        self.assertEqual(urltest["outbounds"], ["Atlas | IT", "Atlas | DE"])

    def test_resolve_effective_filter_precedence(self):
        global_locked = sub_filter.normalize_subscription_filter(
            {"enabled": True, "mode": "allow", "countries": ["DE"], "lock_resellers": True},
            allow_lock=True,
        )
        reseller_custom = sub_filter.normalize_subscription_filter(
            {"enabled": True, "mode": "allow", "countries": ["IT"]},
            allow_lock=False,
        )
        eff, source = sub_filter.resolve_effective_filter(reseller_custom, global_locked)
        self.assertEqual(source, "global_locked")
        self.assertEqual(eff["countries"], ["DE"])

        global_unlocked = sub_filter.normalize_subscription_filter(
            {"enabled": True, "mode": "allow", "countries": ["DE"], "lock_resellers": False},
            allow_lock=True,
        )
        eff2, source2 = sub_filter.resolve_effective_filter(reseller_custom, global_unlocked)
        self.assertEqual(source2, "reseller")
        self.assertEqual(eff2["countries"], ["IT"])

        reseller_off = sub_filter.default_subscription_filter()
        eff3, source3 = sub_filter.resolve_effective_filter(reseller_off, global_unlocked)
        self.assertEqual(source3, "global_default")
        self.assertEqual(eff3["countries"], ["DE"])

        eff4, source4 = sub_filter.resolve_effective_filter(
            reseller_off, sub_filter.default_subscription_filter()
        )
        self.assertEqual(source4, "none")
        self.assertFalse(eff4["enabled"])

    def test_inspect_subscription_payload_never_leaks_hosts_or_secrets(self):
        raw_b64 = base64.b64encode("\n".join(_sample_uri_lines()).encode("utf-8"))
        summary = sub_filter.inspect_subscription_payload(
            raw_b64,
            probe_health=False,
            clean_remark_fn=lambda r: sub_proxy.clean_remark(r, brand="ParsVIP", strip_terms=["nexora"]),
        )
        self.assertEqual(summary["total_nodes"], 6)
        self.assertFalse(summary["health_checked"])
        serialized = json.dumps(summary, ensure_ascii=False)
        for secret in (
            "de1.edge.example",
            "198.51.100.21",
            "11111111-1111-1111-1111-111111111111",
            "secret-hy2-pass",
            "secret-tr-pass",
            "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            "nexora",
        ):
            self.assertNotIn(secret, serialized.lower())

        country_codes = {c["code"] for c in summary["countries"]}
        self.assertEqual(country_codes, {"DE", "IT", "TR", "US", "NL"})

    def test_white_label_proxy_applies_effective_filter_end_to_end(self):
        factory = RequestFactory()
        raw_b64 = base64.b64encode("\n".join(_sample_uri_lines()).encode("utf-8"))
        upstream_resp = httpx.Response(
            200,
            content=raw_b64,
            headers={"content-type": "text/plain; charset=utf-8"},
        )
        fake_reseller = SimpleNamespace(
            id=uuid.uuid4(),
            status="active",
            name="نماینده برلیان",
            subscription_brand="BrillianNet",
            is_direct_admin=False,
            subscription_filter={
                "enabled": True,
                "mode": "allow",
                "countries": ["DE", "IT"],
                "country_order": ["IT", "DE"],
            },
        )
        fake_customer = SimpleNamespace(
            id=uuid.uuid4(),
            reseller_id=fake_reseller.id,
            reseller=fake_reseller,
            status="active",
            connectix_client_id=uuid.uuid4(),
            connectix_username="seller9_reza",
            subscription_token="tok_filter_e2e_12345",
            upstream_subscription_url="https://sub.upstream.example/v/raw",
        )
        with (
            patch.object(sub_proxy, "_lookup_customer_by_token", return_value=fake_customer),
            patch.object(sub_proxy, "_lookup_support_username", return_value=""),
            patch.object(
                sub_proxy,
                "_lookup_global_subscription_filter",
                return_value=sub_filter.default_subscription_filter(),
            ),
            patch.object(sub_proxy, "is_safe_upstream_url", return_value=True),
            patch.object(sub_proxy, "_fetch_upstream_subscription", return_value=upstream_resp),
        ):
            req = factory.get("/sub/tok_filter_e2e_12345", HTTP_USER_AGENT="v2rayNG/1.8.23")
            resp = sub_proxy.white_label_subscription(req, "tok_filter_e2e_12345")

        self.assertEqual(resp.status_code, 200)
        lines = [line for line in base64.b64decode(resp.content).decode("utf-8").splitlines() if line.strip()]
        self.assertEqual(len(lines), 3)
        # First line is IT (vmess), followed by DE lines, all branded BrillianNet, zero TR/US/NL
        decoded_text = unquote("\n".join(lines))
        self.assertNotIn("Istanbul", decoded_text)
        self.assertNotIn("New York", decoded_text)
        self.assertNotIn("Amsterdam", decoded_text)
        self.assertTrue(lines[0].startswith("vmess://"))
        self.assertIn("BrillianNet", decoded_text)

    def test_gb_gigabytes_is_never_misclassified_as_united_kingdom(self):
        self.assertEqual(sub_filter.detect_country("🚦  حجم: 14.8 GB|⏳  زمان: 33 روز").code, "OTHER")
        self.assertTrue(sub_filter.is_info_banner_node("🚦  حجم: 14.8 GB|⏳  زمان: 33 روز"))
        self.assertTrue(sub_filter.is_info_banner_node(" 🔑 یوزرنیم d82akp0a - پسورد 12345"))
        # Real UK / GB node still detects GB accurately
        self.assertEqual(sub_filter.detect_country("🇬🇧 London 01").code, "GB")
        self.assertEqual(sub_filter.detect_country("GB Server 01").code, "GB")
        self.assertEqual(sub_filter.detect_country("UK VIP 02").code, "GB")

    def test_xray_json_array_inspection_filtering_and_white_label_rewriting(self):
        def _xray_item(remark: str, host: str, port: int, proto: str = "vless"):
            settings = (
                {
                    "vnext": [
                        {
                            "address": host,
                            "port": port,
                            "users": [{"id": "11111111-2222-3333-4444-555555555555"}],
                        }
                    ]
                }
                if proto == "vless"
                else {"servers": [{"address": host, "port": port, "password": "secret-xray-pass"}]}
            )
            return {
                "dns": {"servers": ["1.1.1.1"]},
                "stats": {},
                "routing": {"domainStrategy": "IPIfNonMatch"},
                "inbounds": [{"tag": "socks", "port": 10808, "protocol": "socks"}],
                "outbounds": [
                    {"tag": "proxy", "protocol": proto, "settings": settings},
                    {"tag": "direct", "protocol": "freedom", "settings": {"domainStrategy": "UseIP"}},
                    {"tag": "block", "protocol": "blackhole", "settings": {}},
                    {"tag": "dns_out", "protocol": "dns", "settings": {}},
                ],
                "remarks": remark,
            }

        xray_arr = [
            _xray_item(" 🔑 یوزرنیم d82akp0a - پسورد 99999", "127.0.0.1", 443),
            _xray_item("🚦  حجم: 14.8 GB|⏳  زمان: 33 روز", "127.0.0.1", 443),
            _xray_item("🇩🇪 کانکشن 1 | آلمان | جدید", "de1.edge.example", 443),
            _xray_item("🇫🇮 فنلاند | کانکشن 1", "fi1.edge.example", 443),
            _xray_item("🇮🇹 ایتالیا | کانکشن 1", "it1.edge.example", 443, proto="trojan"),
        ]
        raw_json = json.dumps(xray_arr, ensure_ascii=False).encode("utf-8")

        # 1. Inspect skips info banners, never returns fake GB, and never leaks hosts/secrets
        summary = sub_filter.inspect_subscription_payload(
            raw_json,
            probe_health=False,
            clean_remark_fn=lambda r: sub_proxy.clean_remark(
                r, brand="SkyVIP", strip_terms=["nexora", "d82akp0a"]
            ),
        )
        self.assertEqual(summary["total_nodes"], 3)
        self.assertEqual({c["code"] for c in summary["countries"]}, {"DE", "FI", "IT"})
        serialized = json.dumps(summary, ensure_ascii=False)
        self.assertNotIn("de1.edge.example", serialized)
        self.assertNotIn("secret-xray-pass", serialized)
        self.assertNotIn("11111111-2222-3333-4444-555555555555", serialized)

        # 2. Rewrite + Filter delivers ONLY IT then DE with reseller brand and untouched transport
        flt = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "allow",
                "countries": ["DE", "IT"],
                "country_order": ["IT", "DE"],
            }
        )
        rewritten_bytes = sub_proxy.rewrite_subscription_body(
            raw_json,
            brand="SkyVIP",
            strip_terms=["nexora", "d82akp0a"],
            filter_config=flt,
        )
        rewritten = json.loads(rewritten_bytes.decode("utf-8"))
        self.assertEqual(len(rewritten), 2)
        # IT first, DE second
        self.assertIn("ایتالیا", rewritten[0]["remarks"])
        self.assertIn("SkyVIP", rewritten[0]["remarks"])
        self.assertIn("آلمان", rewritten[1]["remarks"])
        self.assertIn("SkyVIP", rewritten[1]["remarks"])
        # Transport & routing preserved untouched
        self.assertEqual(
            rewritten[0]["outbounds"][0]["settings"]["servers"][0]["address"], "it1.edge.example"
        )
        self.assertEqual(rewritten[1]["outbounds"][0]["settings"]["vnext"][0]["address"], "de1.edge.example")
        self.assertEqual(rewritten[1]["routing"]["domainStrategy"], "IPIfNonMatch")

    def test_plaintext_hiddify_comments_rewritten_to_reseller_brand(self):
        raw = (
            "#profile-title: base64:Q29ubmVjdGl4\n"
            "#profile-web-page-url: https://panel.connectix.vip\n"
            "#support-url: https://t.me/connectix\n"
            "vless://11111111-1111-1111-1111-111111111111@de.edge.example:443#Nexora%20DE\n"
        ).encode("utf-8")
        out = sub_proxy.rewrite_subscription_body(raw, brand="Atlas", strip_terms=["nexora"]).decode("utf-8")
        self.assertIn(f"#profile-title: base64:{base64.b64encode(b'Atlas').decode('ascii')}", out)
        self.assertNotIn("connectix.vip", out)
        self.assertNotIn("t.me/connectix", out)
        self.assertIn("Atlas", unquote(out))

    def test_custom_remark_template_and_per_country_names_across_all_formats(self):
        # 1. Pattern "{code}-Vpn-{brand}{num}" -> DE-Vpn-Bestvip1, DE-Vpn-Bestvip2, IT-Vpn-Bestvip1
        cfg_template = sub_filter.normalize_subscription_filter(
            {
                "enabled": False,  # works even without country filtering!
                "remark_template": "{code}-Vpn-{brand}{num}",
            }
        )
        # Plaintext URI list
        uri_lines = [
            "vless://11111111-1111-1111-1111-111111111111@de1.edge.example:443#🇩🇪%20آلمان%201",
            "vless://22222222-2222-2222-2222-222222222222@de2.edge.example:443#🇩🇪%20آلمان%202",
            "trojan://pass@it1.edge.example:443#🇮🇹%20ایتالیا%201",
        ]
        raw_plain = "\n".join(uri_lines).encode("utf-8")
        out_plain = sub_proxy.rewrite_subscription_body(
            raw_plain, brand="Bestvip", strip_terms=["nexora"], filter_config=cfg_template
        ).decode("utf-8")
        remarks_plain = [unquote(line.split("#", 1)[1]) for line in out_plain.splitlines() if "#" in line]
        self.assertEqual(remarks_plain, ["DE-Vpn-Bestvip1", "DE-Vpn-Bestvip2", "IT-Vpn-Bestvip1"])

        # Base64 URI list
        raw_b64 = base64.b64encode(raw_plain)
        out_b64 = base64.b64decode(
            sub_proxy.rewrite_subscription_body(
                raw_b64, brand="Bestvip", strip_terms=["nexora"], filter_config=cfg_template
            )
        ).decode("utf-8")
        remarks_b64 = [unquote(line.split("#", 1)[1]) for line in out_b64.splitlines() if "#" in line]
        self.assertEqual(remarks_b64, ["DE-Vpn-Bestvip1", "DE-Vpn-Bestvip2", "IT-Vpn-Bestvip1"])

        # Xray JSON Array with per-country override (DE without explicit {num} auto-numbers, IT custom)
        cfg_per_country = sub_filter.normalize_subscription_filter(
            {
                "enabled": True,
                "mode": "allow",
                "countries": ["DE", "IT"],
                "country_order": ["DE", "IT"],
                "remark_template": "{flag} {code}-{brand}-{num}",
                "country_names": {
                    "DE": "DE-Vpn-Bestvip",
                    "IT": "🇮🇹 ایتالیا VIP {num}",
                },
            }
        )
        xray_items = [
            {
                "remarks": "🇩🇪 کانکشن 1 | آلمان",
                "outbounds": [
                    {
                        "tag": "proxy",
                        "protocol": "vless",
                        "settings": {"vnext": [{"address": "de1.edge.example", "port": 443}]},
                    }
                ],
            },
            {
                "remarks": "🇩🇪 کانکشن 2 | آلمان",
                "outbounds": [
                    {
                        "tag": "proxy",
                        "protocol": "vless",
                        "settings": {"vnext": [{"address": "de2.edge.example", "port": 443}]},
                    }
                ],
            },
            {
                "remarks": "🇮🇹 میلان",
                "outbounds": [
                    {
                        "tag": "proxy",
                        "protocol": "trojan",
                        "settings": {"servers": [{"address": "it1.edge.example", "port": 443}]},
                    }
                ],
            },
            {
                "remarks": "🇹🇷 استانبول",
                "outbounds": [
                    {
                        "tag": "proxy",
                        "protocol": "vless",
                        "settings": {"vnext": [{"address": "tr1.edge.example", "port": 443}]},
                    }
                ],
            },
        ]
        out_xray = json.loads(
            sub_proxy.rewrite_subscription_body(
                json.dumps(xray_items, ensure_ascii=False).encode("utf-8"),
                brand="Bestvip",
                strip_terms=[],
                filter_config=cfg_per_country,
            ).decode("utf-8")
        )
        self.assertEqual(
            [item["remarks"] for item in out_xray],
            ["DE-Vpn-Bestvip1", "DE-Vpn-Bestvip2", "🇮🇹 ایتالیا VIP 1"],
        )

        # Sing-box JSON preserves valid selector/urltest references with custom names
        singbox = {
            "outbounds": [
                {
                    "type": "selector",
                    "tag": "Proxy",
                    "outbounds": ["Auto", "DE 1", "DE 2", "direct"],
                    "default": "DE 1",
                },
                {"type": "urltest", "tag": "Auto", "outbounds": ["DE 1", "DE 2"]},
                {"type": "vless", "tag": "DE 1", "server": "de1.edge.example", "server_port": 443},
                {"type": "vless", "tag": "DE 2", "server": "de2.edge.example", "server_port": 443},
                {"type": "direct", "tag": "direct"},
            ]
        }
        out_sb = json.loads(
            sub_proxy.rewrite_subscription_body(
                json.dumps(singbox).encode("utf-8"),
                brand="Bestvip",
                strip_terms=[],
                filter_config=cfg_template,
            ).decode("utf-8")
        )
        selector = next(ob for ob in out_sb["outbounds"] if ob["type"] == "selector")
        urltest = next(ob for ob in out_sb["outbounds"] if ob["type"] == "urltest")
        self.assertEqual(selector["outbounds"], ["Auto", "DE-Vpn-Bestvip1", "DE-Vpn-Bestvip2", "direct"])
        self.assertEqual(selector["default"], "DE-Vpn-Bestvip1")
        self.assertEqual(urltest["outbounds"], ["DE-Vpn-Bestvip1", "DE-Vpn-Bestvip2"])

    def test_sub_guard_ip_extraction_app_detection_and_happ_headers(self):
        from core import sub_guard

        factory = RequestFactory()
        req_cf = factory.get(
            "/sub/tok",
            HTTP_CF_CONNECTING_IP="5.200.10.22",
            HTTP_X_FORWARDED_FOR="10.0.0.1, 198.51.100.5",
            HTTP_USER_AGENT="V2Box/5.14.0 (iOS)",
        )
        # Default (NEXORA_TRUST_CF_HEADER=False): spoofed CF header is ignored, rightmost non-proxy XFF wins
        self.assertEqual(sub_guard.extract_client_ip(req_cf), "198.51.100.5")
        req_real_cf = factory.get(
            "/sub/tok",
            HTTP_CF_CONNECTING_IP="5.200.10.22",
            HTTP_X_FORWARDED_FOR="10.0.0.1, 173.245.48.10",
            HTTP_USER_AGENT="V2Box/5.14.0 (iOS)",
        )
        with override_settings(NEXORA_TRUST_CF_HEADER=True):
            self.assertEqual(sub_guard.extract_client_ip(req_cf), "198.51.100.5")
            self.assertEqual(sub_guard.extract_client_ip(req_real_cf), "5.200.10.22")
        self.assertEqual(sub_guard.detect_client_app("V2Box/5.14.0 (iOS)"), "V2Box")
        self.assertEqual(sub_guard.detect_client_app("Happ/2.1.0"), "Happ")
        self.assertEqual(sub_guard.detect_client_app("v2rayNG/1.8.23"), "v2rayNG")

        req_xff = factory.get(
            "/sub/tok",
            HTTP_X_FORWARDED_FOR="172.18.0.2, 5.200.44.88",
            HTTP_USER_AGENT="v2rayNG/1.8.23",
        )
        self.assertEqual(sub_guard.extract_client_ip(req_xff), "5.200.44.88")
        self.assertEqual(sub_guard.normalize_ip_identifier("5.200.44.88", "exact"), "5.200.44.88")
        self.assertEqual(sub_guard.normalize_ip_identifier("5.200.44.88", "subnet24"), "5.200.44.0/24")

        guard_cfg = sub_filter.normalize_subscription_filter(
            {
                "guard_enabled": True,
                "guard_hwid_enabled": True,
                "happ_hide_settings": True,
                "happ_announce": "پشتیبانی ۲۴ ساعته",
            }
        )
        headers = sub_proxy.build_proxy_response_headers(
            {},
            brand="Bestvip",
            support_username="bestvip_help",
            filter_config=guard_cfg,
        )
        self.assertEqual(headers["hide-settings"], "1")
        self.assertEqual(headers["subscription-always-hwid-enable"], "1")
        self.assertEqual(
            headers["announce"],
            "base64:" + base64.b64encode("پشتیبانی ۲۴ ساعته".encode("utf-8")).decode("ascii"),
        )
