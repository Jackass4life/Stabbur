"""Eksport og backup. Hvert modul bidrager med sine egne tabeller via hooket 'export'."""
import sqlite3
from datetime import datetime

from ...core.http import Router
from fastapi.responses import FileResponse, JSONResponse

from ...core import context
from ...core.db import connect, current_path, tx
from ...core.module import Module
from ...core.registry import registry

router = Router(prefix="/api")


@router.get("/export")
def export():
    context.require_admin()
    with tx() as c:
        data = {"modules": list(registry.modules), **registry.collect("export", c)}
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    return JSONResponse(data, headers={"Content-Disposition": f'attachment; filename="stabbur-{stamp}.json"'})


@router.get("/backup")
def backup():
    """Konsistent kopi af hele SQLite-filen (online backup-API). Kun admin: filen indeholder alle adgangskode-hashes."""
    context.require_admin()
    tmp = current_path() + ".backup"
    src, dst = connect(), sqlite3.connect(tmp)
    with dst:
        src.backup(dst)
    src.close()
    dst.close()
    stamp = datetime.now().strftime("%Y%m%d-%H%M")
    return FileResponse(tmp, filename=f"stabbur-{stamp}.db", media_type="application/octet-stream")


module = Module(
    name="backup",
    title="Eksport og backup",
    description="Download alle data som JSON eller hele databasen",
    requires=("auth",),
    router=router,
    frontend="backup",
)
