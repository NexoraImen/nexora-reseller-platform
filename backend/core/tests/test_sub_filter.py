import base64
import json
import uuid
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import unquote

import httpx
from django.test import RequestFactory, SimpleTestCase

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
