import getpass

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.crypto import salted_hmac

from core.models import LoginAttempt, User


class Command(BaseCommand):
    help = "Reset password for an existing administrator account and invalidate all active sessions."

    def add_arguments(self, parser):
        parser.add_argument("username", help="Existing superuser username")

    def handle(self, *args, username, **options):
        clean_username = username.strip().lower()
        user = (
            User.objects.using("control")
            .filter(username__iexact=clean_username, is_superuser=True, reseller__isnull=True)
            .first()
        )
        if not user:
            raise CommandError("Administrator account not found.")

        password = getpass.getpass("New administrator password: ")
        confirm = getpass.getpass("Confirm new password: ")
        if password != confirm:
            raise CommandError("Passwords did not match.")
        try:
            validate_password(password, user=user)
        except ValidationError as exc:
            raise CommandError("; ".join(exc.messages)) from exc

        with transaction.atomic(using="control"):
            locked = User.objects.using("control").select_for_update().get(pk=user.pk)
            locked.set_password(password)
            locked.session_version = int(locked.session_version or 1) + 1
            locked.is_active = True
            locked.save(using="control", update_fields=["password", "session_version", "is_active"])
        throttle_key = salted_hmac("login-username", clean_username, algorithm="sha256").hexdigest()
        LoginAttempt.objects.using("default").filter(key=throttle_key).delete()
        self.stdout.write("Administrator password updated and active sessions invalidated.")
