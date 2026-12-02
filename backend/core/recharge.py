"""Manual funding requests: submitting a receipt reference never credits money."""

from django.db import transaction
from django.utils import timezone
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from . import services
from .api import Conflict
from .models import Reseller, WalletRechargeRequest
from .serializers import StrictSerializer


class RechargeInput(StrictSerializer):
    amount_toman = serializers.IntegerField(min_value=1, max_value=10_000_000_000)
    reference = serializers.CharField(min_length=4, max_length=100)
    note = serializers.CharField(required=False, allow_blank=True, max_length=255, default="")


class RechargeReviewInput(StrictSerializer):
    outcome = serializers.ChoiceField(choices=["approved", "rejected"])
    review_note = serializers.CharField(min_length=4, max_length=255)


class RechargeOutput(serializers.ModelSerializer):
    reseller_name = serializers.CharField(source="reseller.name", read_only=True)

    class Meta:
        model = WalletRechargeRequest
        fields = [
            "id",
            "reseller_id",
            "reseller_name",
            "amount_toman",
            "reference",
            "note",
            "status",
            "review_note",
            "journal_id",
            "created_at",
            "reviewed_at",
        ]
        read_only_fields = fields


RECHARGE_RESPONSE = inline_serializer(name="RechargeResponse", fields={"data": RechargeOutput()})
RECHARGE_LIST_RESPONSE = inline_serializer(
    name="RechargeListResponse", fields={"data": RechargeOutput(many=True)}
)


def submit_request(user, data):
    services.require_permission(user, "wallet.recharge")
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=user.reseller_id)
        if tenant.status != Reseller.Status.ACTIVE:
            raise Conflict("حساب نمایندگی فعال نیست.")
        if "wallet.recharge" not in tenant.permissions:
            from rest_framework.exceptions import PermissionDenied

            raise PermissionDenied()
        existing = (
            WalletRechargeRequest.objects.using("control")
            .filter(reseller=tenant, reference=data["reference"])
            .first()
        )
        if existing:
            if existing.amount_toman != data["amount_toman"] or existing.note != data["note"]:
                raise Conflict("این مرجع قبلاً با مشخصات متفاوت ثبت شده است.")
            return existing, False
        if (
            WalletRechargeRequest.objects.using("control").filter(reseller=tenant, status="pending").count()
            >= 10
        ):
            raise Conflict("حداکثر ده درخواست در انتظار بررسی مجاز است.")
        row = WalletRechargeRequest.objects.using("control").create(
            reseller=tenant, requested_by=user, **data
        )
        services.audit(
            user, tenant, "wallet.recharge_requested", fields=["amount_toman", "reference"], using="control"
        )
        return row, True


def review_request(actor, pk, data):
    services.require_admin(actor)
    row = WalletRechargeRequest.objects.using("control").get(pk=pk)
    # Always lock the reseller first, matching all other wallet writers.
    with transaction.atomic(using="control"):
        tenant = Reseller.objects.using("control").select_for_update().get(pk=row.reseller_id)
        row = WalletRechargeRequest.objects.using("control").select_for_update().get(pk=pk)
        if row.status != "pending":
            if row.status == data["outcome"]:
                return row
            raise Conflict("درخواست قبلاً تعیین تکلیف شده است.")
        if data["outcome"] == "approved":
            row.journal, _ = services.post_wallet_adjustment(
                actor,
                tenant.id,
                direction="credit",
                amount=row.amount_toman,
                reason=f"تأیید شارژ دستی: {data['review_note']}"[:255],
                reference=f"recharge:{row.id}",
            )
        row.status = data["outcome"]
        row.review_note = data["review_note"]
        row.reviewed_by = actor
        row.reviewed_at = timezone.now()
        row.save(
            using="control", update_fields=["status", "review_note", "reviewed_by", "reviewed_at", "journal"]
        )
        services.audit(
            actor, tenant, f"wallet.recharge_{row.status}", fields=["status", "review_note"], using="control"
        )
        return row


class RechargeRequests(APIView):
    @extend_schema(responses=RECHARGE_LIST_RESPONSE)
    def get(self, request):
        if request.user.is_superuser:
            services.require_admin(request.user)
            rows = WalletRechargeRequest.objects.using("control").all()
        else:
            services.require_permission(request.user, "wallet.read")
            rows = WalletRechargeRequest.objects.filter(reseller_id=request.user.reseller_id)
        rows = rows.select_related("reseller").order_by("-created_at", "id")[:100]
        return Response({"data": RechargeOutput(rows, many=True).data})

    @extend_schema(request=RechargeInput, responses={200: RECHARGE_RESPONSE, 201: RECHARGE_RESPONSE})
    def post(self, request):
        form = RechargeInput(data=request.data)
        form.is_valid(raise_exception=True)
        row, created = submit_request(request.user, form.validated_data)
        return Response({"data": RechargeOutput(row).data}, status=201 if created else 200)


class RechargeReview(APIView):
    @extend_schema(request=RechargeReviewInput, responses=RECHARGE_RESPONSE)
    def post(self, request, pk):
        form = RechargeReviewInput(data=request.data)
        form.is_valid(raise_exception=True)
        return Response({"data": RechargeOutput(review_request(request.user, pk, form.validated_data)).data})
