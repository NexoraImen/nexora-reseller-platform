from unittest.mock import patch

import httpx
from django.test import SimpleTestCase

from core import connectix as cx


class ConnectixAdapterTests(SimpleTestCase):
    def setUp(self):
        cx.invalidate_cache()

    def test_is_configured_false_by_default(self):
        with patch.object(cx.settings, "CONNECTIX_API_TOKEN", ""):
            self.assertFalse(cx.is_configured())
        with patch.object(cx.settings, "CONNECTIX_API_TOKEN", "   "):
            self.assertFalse(cx.is_configured())

    def test_is_configured_true_when_token_set(self):
        with patch.object(cx.settings, "CONNECTIX_API_TOKEN", "sample_token"):
            self.assertTrue(cx.is_configured())

    def test_http_client_preserves_externel_base_path_and_auth(self):
        seen_requests: list[httpx.Request] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen_requests.append(request)
            if request.url.path.endswith("/seller/balance"):
                return httpx.Response(200, json={"wallet_balance": 250000, "currency": "IRT"})
            return httpx.Response(200, json={"plans": [{"title": "VIP", "sell_price": 50000}]})

        transport = httpx.MockTransport(handler)
        with (
            patch.object(
                cx.settings, "CONNECTIX_API_BASE_URL", "https://seller-api.connectix.vip/externel/v1"
            ),
            patch.object(cx.settings, "CONNECTIX_API_TOKEN", "secret-token-value"),
        ):
            balance = cx.get_balance(transport=transport)
            plans = cx.get_enabled_plans(transport=transport)

        self.assertEqual(balance["currency"], "IRT")
        self.assertEqual(len(plans), 1)
        self.assertEqual(
            [str(req.url) for req in seen_requests],
            [
                "https://seller-api.connectix.vip/externel/v1/seller/balance",
                "https://seller-api.connectix.vip/externel/v1/clients/get-enabled-plans",
            ],
        )
        for req in seen_requests:
            self.assertEqual(req.headers["authorization"], "Bearer secret-token-value")
            self.assertEqual(req.headers["accept"], "application/json")

    def test_http_errors_return_none_without_crashing(self):
        transport = httpx.MockTransport(lambda req: httpx.Response(401, json={"message": "Unauthenticated."}))
        with patch.object(cx.settings, "CONNECTIX_API_TOKEN", "bad-token"):
            self.assertIsNone(cx.get_balance(transport=transport))
            self.assertIsNone(cx.get_enabled_plans(transport=transport))

    def test_build_dashboard_info_when_not_configured(self):
        with patch.object(cx, "is_configured", return_value=False):
            info = cx.build_dashboard_info(is_admin=True)
            self.assertEqual(info, {"available": False, "reason": "not_configured"})

    def test_build_dashboard_info_admin_handles_nulls(self):
        mock_balance = {
            "wallet_balance": None,
            "currency": None,
            "available_credit": "2000000",
            "is_blocked_by_unpaid_invoice": False,
        }
        mock_plans = [
            {
                "id": "1",
                "title": "یک‌ماهه VIP",
                "sell_price": None,
                "traffic_amount": 30,
                "full_period_text": "۳۰ روز",
                "type": "Premium",
                "count_of_devices": None,
            }
        ]
        with (
            patch.object(cx, "is_configured", return_value=True),
            patch.object(cx, "get_balance", return_value=mock_balance),
            patch.object(cx, "get_enabled_plans", return_value=mock_plans),
        ):
            info = cx.build_dashboard_info(is_admin=True)
            self.assertTrue(info["available"])
            self.assertEqual(info["enabled_plans_count"], 1)
            self.assertEqual(info["balance"]["wallet_balance"], 0.0)
            self.assertEqual(info["balance"]["available_credit"], 2000000.0)
            self.assertEqual(info["balance"]["currency"], "IRT")
            self.assertEqual(info["enabled_plans"][0]["sell_price"], 0)
            self.assertEqual(info["enabled_plans"][0]["count_of_devices"], 0)

    def test_build_dashboard_info_reseller_success(self):
        mock_plans = [
            {
                "id": "2",
                "title": "نامحدود ویژه",
                "sell_price": 120000,
                "traffic_amount": "Unlimited",
                "full_period_text": "۳۰ روز",
                "type": "Premium",
                "count_of_devices": 3,
            }
        ]
        with (
            patch.object(cx, "is_configured", return_value=True),
            patch.object(cx, "get_enabled_plans", return_value=mock_plans),
        ):
            info = cx.build_dashboard_info(is_admin=False)
            self.assertTrue(info["available"])
            self.assertNotIn("balance", info)
            self.assertEqual(info["enabled_plans_count"], 1)
            self.assertEqual(info["enabled_plans"][0]["traffic_amount"], "Unlimited")

    def test_build_dashboard_info_failure(self):
        with (
            patch.object(cx, "is_configured", return_value=True),
            patch.object(cx, "get_balance", return_value=None),
            patch.object(cx, "get_enabled_plans", return_value=None),
        ):
            info = cx.build_dashboard_info(is_admin=True)
            self.assertEqual(info, {"available": False, "reason": "connection_failed"})

    def test_list_clients_and_show_client_preserve_base_path_and_strip_secrets(self):
        seen_urls: list[str] = []

        def handler(request: httpx.Request) -> httpx.Response:
            seen_urls.append(str(request.url))
            if request.url.path.endswith("/clients"):
                return httpx.Response(
                    200,
                    json={
                        "total_clients": 1,
                        "clients": {
                            "current_page": 1,
                            "per_page": 20,
                            "total": 1,
                            "last_page": 1,
                            "data": [
                                {
                                    "id": "11111111-1111-1111-1111-111111111111",
                                    "username": "vip_test",
                                    "password": "SHOULD_NOT_LEAK",
                                    "notes": "PRIVATE_NOTE",
                                    "name": "تست",
                                    "is_active": True,
                                }
                            ],
                        },
                    },
                )
            return httpx.Response(
                200,
                json={
                    "client": {
                        "id": "11111111-1111-1111-1111-111111111111",
                        "username": "vip_test",
                        "password": "SHOULD_NOT_LEAK",
                        "subscription_link": "https://sub.example.test/abc",
                        "active_plan": {
                            "title": "Unlimited",
                            "used_traffic": 2.5,
                            "traffic_amount": "Unlimited",
                        },
                        "plans": [],
                    }
                },
            )

        transport = httpx.MockTransport(handler)
        with (
            patch.object(
                cx.settings, "CONNECTIX_API_BASE_URL", "https://seller-api.connectix.vip/externel/v1"
            ),
            patch.object(cx.settings, "CONNECTIX_API_TOKEN", "token-123"),
        ):
            listed = cx.list_clients(page=1, per_page=20, query="vip", transport=transport)
            detail = cx.show_client("11111111-1111-1111-1111-111111111111", transport=transport)

        self.assertEqual(len(listed["data"]), 1)
        self.assertNotIn("password", listed["data"][0])
        self.assertNotIn("notes", listed["data"][0])
        self.assertEqual(detail["subscription_link"], "https://sub.example.test/abc")
        self.assertNotIn("password", detail)
        self.assertEqual(
            seen_urls,
            [
                "https://seller-api.connectix.vip/externel/v1/clients?page=1&recordPerPage=20&username=vip",
                "https://seller-api.connectix.vip/externel/v1/clients/show?id=11111111-1111-1111-1111-111111111111",
            ],
        )

    def test_write_helpers_multipart_and_classification(self):
        captured: list[tuple[str, str, bytes]] = []

        def handler(request: httpx.Request) -> httpx.Response:
            captured.append((request.method, str(request.url), request.read()))
            if request.url.path.endswith("/clients/store"):
                ct = request.headers.get("content-type", "")
                self.assertIn("multipart/form-data", ct)
                return httpx.Response(
                    200,
                    json={
                        "message": "client has been created",
                        "client_id": "22222222-2222-2222-2222-222222222222",
                        "text_to_copy": "username: `vip`",
                    },
                )
            if request.url.path.endswith("/clients/add-plan"):
                return httpx.Response(422, json={"message": "Insufficient credit"})
            if request.url.path.endswith("/clients/extend-plan"):
                return httpx.Response(502, json={"message": "Bad Gateway"})
            return httpx.Response(200, json={"message": "client has been updated"})

        transport = httpx.MockTransport(handler)
        with patch.object(cx.settings, "CONNECTIX_API_TOKEN", "token-w"):
            created = cx.create_client(
                password="pass9",
                plan_id="f6064afb-9547-438c-8ced-6359356cf230",
                name="Ali",
                enable_plan_after_first_login=True,
                is_child_protection_enabled=False,
                transport=transport,
            )
            rejected = cx.add_plan_to_client(client_id="c1", plan_id="p1", transport=transport)
            ambiguous = cx.extend_client_plan(
                client_id="c1", client_plan_id="cp1", extend_days=3, transport=transport
            )
            toggled = cx.set_client_active(client_id="c1", is_active=False, transport=transport)

        store_body = captured[0][2].decode("utf-8", errors="ignore")
        self.assertIn('name="enable_plan_after_first_login"\r\n\r\n1\r\n', store_body)
        self.assertIn('name="is_child_protection_enabled"\r\n\r\n0\r\n', store_body)
        self.assertNotIn('name="enable_plan_after_first_login"\r\n\r\ntrue', store_body)
        self.assertEqual(created["outcome"], "succeeded")
        self.assertEqual(created["data"]["client_id"], "22222222-2222-2222-2222-222222222222")
        self.assertEqual(rejected["outcome"], "rejected")
        self.assertEqual(rejected["status_code"], 422)
        self.assertEqual(ambiguous["outcome"], "ambiguous")
        self.assertEqual(ambiguous["status_code"], 502)
        self.assertEqual(toggled["outcome"], "succeeded")
