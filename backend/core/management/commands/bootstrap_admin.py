from getpass import getpass

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from core.models import User


class Command(BaseCommand):
    help = "Create the initial administrator interactively; never accepts a password argument."

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, username, **options):
        username = username.lower()
        if User.objects.using("control").filter(username__iexact=username).exists():
            raise CommandError("Username already exists; no account was changed.")
        user = User(username=username, is_staff=True, is_superuser=True)
        password = getpass("New administrator password: ")
        if password != getpass("Confirm password: "):
            raise CommandError("Passwords do not match.")
        try:
            validate_password(password, user)
            user.full_clean(exclude=["password"])
        except ValidationError as exc:
            raise CommandError(str(exc)) from exc
        user.set_password(password)
        user.save(using="control")
        self.stdout.write(self.style.SUCCESS("Administrator created."))
