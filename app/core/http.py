"""Hurtig JSON til API'et.

FastAPI kører normalt alle svar gennem jsonable_encoder, som går rekursivt gennem hver værdi. Det var
~60 % af CPU-tiden på de tunge endpoints. Vores svar er allerede rene dicts/lister fra SQLite, så de
serialiseres direkte (orjson, hvis installeret, ellers stdlib json i C).

Moduler bruger `Router` i stedet for `fastapi.APIRouter`. Alt andet er uændret.
"""
import functools
import inspect

from fastapi import APIRouter
from fastapi.responses import Response

try:
    import orjson

    def dumps(obj) -> bytes:
        return orjson.dumps(obj, option=orjson.OPT_NON_STR_KEYS)
except ImportError:                                    # fungerer også uden orjson
    import json

    def dumps(obj) -> bytes:
        return json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode()


class FastJSON(Response):
    media_type = "application/json"

    def render(self, content) -> bytes:
        return dumps(content)


def _wrap(result):
    return result if isinstance(result, Response) else FastJSON(result)


def fast(endpoint):
    """Pak et endpoint ind, så dets dict/liste returneres som færdig JSON. Signaturen bevares (wraps)."""
    if inspect.iscoroutinefunction(endpoint):
        @functools.wraps(endpoint)
        async def wrapper(*a, **kw):
            return _wrap(await endpoint(*a, **kw))
    else:
        @functools.wraps(endpoint)
        def wrapper(*a, **kw):
            return _wrap(endpoint(*a, **kw))
    return wrapper


class Router(APIRouter):
    def add_api_route(self, path, endpoint, **kwargs):
        return super().add_api_route(path, fast(endpoint), **kwargs)
