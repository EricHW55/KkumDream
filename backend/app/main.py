import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import quote

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.router import api_router
from app.core.config import settings
from app.core.scheduler import run_billing_reconciliation_loop, run_midnight_cleanup_loop
from app.core.watchdog import run_watchdog_loop
from app.web_pages import (
    build_account_deletion_html,
    build_child_safety_html,
    build_marketing_landing_html,
    build_moderation_admin_html,
    build_privacy_policy_html,
    build_share_landing_html,
    build_support_html,
    build_terms_html,
)
from app.workers.image_worker import run_image_backup_loop

STATIC_DIR = Path(__file__).resolve().parent / "static"


@asynccontextmanager
async def _lifespan(app: FastAPI):
    settings.validate_production_settings()
    cleanup_task = asyncio.create_task(run_midnight_cleanup_loop())
    image_backup_task = asyncio.create_task(run_image_backup_loop())
    billing_configured = (
        settings.google_play_service_account_json or settings.google_play_service_account_file
    )
    billing_task = (
        asyncio.create_task(run_billing_reconciliation_loop())
        if billing_configured
        else None
    )
    # Not on a developer's computer: a debugger pause or sleep would end the server.
    watchdog_task = (
        asyncio.create_task(run_watchdog_loop()) if settings.environment == "production" else None
    )
    try:
        yield
    finally:
        tasks = [
            task
            for task in (cleanup_task, image_backup_task, billing_task, watchdog_task)
            if task is not None
        ]
        for task in tasks:
            task.cancel()
        for task in tasks:
            try:
                await task
            except asyncio.CancelledError:
                pass


def create_app() -> FastAPI:
    app = FastAPI(title=settings.app_name, version="0.1.0", lifespan=_lifespan)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(api_router, prefix=settings.api_v1_prefix)
    if STATIC_DIR.exists():
        app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

    @app.get("/", response_class=HTMLResponse, include_in_schema=False)
    async def marketing_landing_page() -> HTMLResponse:
        return HTMLResponse(
            build_marketing_landing_html(
                play_store_url=settings.android_play_store_url,
                app_store_url=settings.ios_app_store_url,
                support_email=settings.app_support_email,
            )
        )

    @app.get("/support", response_class=HTMLResponse, include_in_schema=False)
    async def support_page() -> HTMLResponse:
        return HTMLResponse(
            build_support_html(
                play_store_url=settings.android_play_store_url,
                app_store_url=settings.ios_app_store_url,
                support_email=settings.app_support_email,
            )
        )

    @app.get("/admin/moderation", response_class=HTMLResponse, include_in_schema=False)
    async def moderation_admin_page() -> HTMLResponse:
        return HTMLResponse(build_moderation_admin_html())

    @app.get("/favicon.ico", include_in_schema=False)
    async def favicon() -> FileResponse:
        return FileResponse(STATIC_DIR / "marketing" / "app_icon_dawn_moon.png")

    @app.get("/d/{dream_id}", response_class=HTMLResponse, include_in_schema=False)
    async def dream_share_landing(dream_id: str, claim: str | None = None) -> HTMLResponse:
        encoded_dream_id = quote(dream_id, safe="")
        deep_link = f"kkumdream://d/{encoded_dream_id}"
        if claim:
            deep_link = f"{deep_link}?claim={quote(claim, safe='')}"
        html = build_share_landing_html(
            deep_link=deep_link,
            play_store_url=settings.android_play_store_url,
            app_store_url=settings.ios_app_store_url,
        )
        return HTMLResponse(html)

    @app.get("/r/{invite_code}", response_class=HTMLResponse, include_in_schema=False)
    async def room_invite_landing(invite_code: str) -> HTMLResponse:
        encoded_invite_code = quote(invite_code, safe="")
        deep_link = f"kkumdream://r/{encoded_invite_code}"
        html = build_share_landing_html(
            deep_link=deep_link,
            play_store_url=settings.android_play_store_url,
            app_store_url=settings.ios_app_store_url,
            title="꿈방 초대",
            heading="꿈방 초대",
            description=(
                "앱이 설치되어 있으면 꿈드림이 열려 꿈방에 참가하고, "
                "설치되어 있지 않으면 설치 페이지로 이동합니다."
            ),
            button_label="앱에서 꿈방 참가",
        )
        return HTMLResponse(html)

    @app.get("/account-deletion", response_class=HTMLResponse, include_in_schema=False)
    async def account_deletion_page() -> HTMLResponse:
        return HTMLResponse(
            build_account_deletion_html(
                app_name="꿈드림",
                support_email=settings.app_support_email,
            )
        )

    @app.get("/child-safety", response_class=HTMLResponse, include_in_schema=False)
    async def child_safety_page() -> HTMLResponse:
        return HTMLResponse(
            build_child_safety_html(
                app_name=settings.app_name,
                support_email=settings.app_support_email,
            )
        )

    @app.get("/privacy", response_class=HTMLResponse, include_in_schema=False)
    async def privacy_policy_page() -> HTMLResponse:
        return HTMLResponse(
            build_privacy_policy_html(
                app_name="꿈드림",
                support_email=settings.app_support_email,
            )
        )

    @app.get("/terms", response_class=HTMLResponse, include_in_schema=False)
    async def terms_of_service_page() -> HTMLResponse:
        return HTMLResponse(
            build_terms_html(
                app_name="꿈드림",
                support_email=settings.app_support_email,
            )
        )

    @app.get("/.well-known/assetlinks.json", include_in_schema=False)
    async def android_asset_links() -> JSONResponse:
        if not settings.android_app_link_sha256_fingerprints:
            return JSONResponse([])
        return JSONResponse(
            [
                {
                    "relation": ["delegate_permission/common.handle_all_urls"],
                    "target": {
                        "namespace": "android_app",
                        "package_name": settings.android_package_name,
                        "sha256_cert_fingerprints": (
                            settings.android_app_link_sha256_fingerprints
                        ),
                    },
                }
            ]
        )

    @app.get("/.well-known/apple-app-site-association", include_in_schema=False)
    async def apple_app_site_association() -> JSONResponse:
        details = []
        if settings.ios_app_id:
            details.append(
                {
                    "appIDs": [settings.ios_app_id],
                    "components": [{"/": "/d/*"}, {"/": "/r/*"}],
                }
            )
        return JSONResponse({"applinks": {"details": details}})

    return app


app = create_app()
