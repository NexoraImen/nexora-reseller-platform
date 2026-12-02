from contextlib import contextmanager

from django.db import connections, transaction


class MigrationRouter:
    def allow_relation(self, obj1, obj2, **hints):
        aliases = {"default", "control", "migration"}
        if obj1._state.db in aliases and obj2._state.db in aliases:
            return True
        return None

    def allow_migrate(self, db, app_label, model_name=None, **hints):
        return db == "migration"


@contextmanager
def tenant_context(reseller_id):
    with transaction.atomic(using="default"):
        with connections["default"].cursor() as cursor:
            cursor.execute("SELECT current_setting('nexora.reseller_id', true)")
            previous = cursor.fetchone()[0] or ""
            cursor.execute(
                "SELECT set_config('nexora.reseller_id', %s, true)", [str(reseller_id) if reseller_id else ""]
            )
        try:
            yield
        finally:
            if not connections["default"].needs_rollback:
                with connections["default"].cursor() as cursor:
                    cursor.execute("SELECT set_config('nexora.reseller_id', %s, true)", [previous])
