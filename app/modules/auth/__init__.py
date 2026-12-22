"""Login, sessioner og brugere. Påkrævet: alle andre endpoints kræver en indlogget bruger."""
from fastapi.responses import JSONResponse

from ...core import context
from ...core.module import Module
from . import api, schema, security


def _context_hook(request, c, is_public):
    """Sæt den indloggede bruger i konteksten, eller afvis forespørgslen med 401."""
    user = security.session_user(c, request.cookies.get(security.COOKIE))
    if not user and not is_public:
        return JSONResponse({"detail": "Log ind først"}, status_code=401)
    return [context.set_user(user)]


def setup(reg):
    reg.on("request.context", _context_hook, order=10)
    reg.on("startup", lambda: _bootstrap())


def _bootstrap():
    from ...core.db import tx
    with tx() as c:
        schema.bootstrap_admin(c)
        c.execute("DELETE FROM sessions WHERE expires_at < ?", (security._now().isoformat(),))   # udløbne sessioner


module = Module(
    name="auth",
    title="Login og brugere",
    description="Login, sessioner, roller og brugeradministration",
    required=True,
    migrations=schema.MIGRATIONS,
    router=api.router,
    public_paths=api.PUBLIC,
    setup=setup,
    frontend="auth",
)
