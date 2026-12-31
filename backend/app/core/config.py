import logging
from functools import lru_cache

from pydantic import Field, computed_field
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "KKUMDREAM"
    environment: str = "local"
    api_v1_prefix: str = "/api/v1"
    cors_origins: list[str] = ["*"]
    app_support_email: str = "yueric55@gmail.com"

    chat_listen_url: str | None = None
    database_url: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/kkumdream"
    auth_mock_user_id: str | None = None
    supabase_jwt_secret: str | None = None
    app_jwt_secret: str = "change-me-in-production"
    app_jwt_expire_days: int = 30
    google_web_client_id: str | None = None

    # Safety / moderation. When this many *distinct* users, or more than half of the
    # people who can see it, report the same dream, comment or message, it is
    # auto-hidden (masked as "신고됨") without an operator. The admin token guards the
    # moderation endpoints.
    report_auto_hide_threshold: int = 5
    admin_api_token: str | None = None

    ai_mock_mode: bool = True
    anthropic_api_key: str | None = None
    anthropic_text_model: str = "claude-haiku-5-5"
    replicate_api_token: str | None = None
    replicate_image_model: str = "prunaai/p-image-ideogram"

    r2_account_id: str | None = None
    r2_access_key_id: str | None = None
    r2_secret_access_key: str | None = None
    r2_bucket: str | None = None
    r2_public_base_url: str = "https://img.kkumdream.app"

    firebase_credentials_json: str | None = Field(default=None)

    # Google Play billing (subscription verification + RTDN).
    # Prod: set the JSON env var (fly secret). Local: point the file path at secrets/.
    google_play_service_account_json: str | None = None
    google_play_service_account_file: str | None = None
    google_play_product_id: str = "kkumdream_pass_monthly"
    google_play_product_ids: list[str] = []
    ios_product_id: str = "kkumdream_pass_monthly_ios"
    ios_product_ids: list[str] = []
    apple_iap_issuer_id: str | None = None
    apple_iap_key_id: str | None = None
    apple_iap_private_key: str | None = None
    ios_bundle_id: str = "com.kkumdreammobile"
    # Sign in with Apple. The key revokes access when an account is deleted.
    apple_team_id: str = "84RZU4BF8M"
    apple_sign_in_key_id: str | None = None
    apple_sign_in_private_key: str | None = None
    # Service account email Pub/Sub uses to sign OIDC tokens on RTDN push requests.
    google_play_rtdn_audience: str | None = None
    google_play_rtdn_service_account: str | None = None
    billing_reconciliation_interval_seconds: int = 60 * 60 * 6
    billing_reconciliation_initial_delay_seconds: int = 60

    # Which values are free; anything else is pass-only. Override via env
    # (JSON arrays) to change locks without an app release — the client reads these
    # through GET /billing/pass-info.
    free_card_colors: list[str] = ["beige", "ivory", "peach"]
    free_card_frames: list[str] = ["classic", "ticket"]
    free_font_styles: list[str] = ["dahaeng", "daegwangyuri", "rounded", "clean"]
    free_image_textures: list[str] = ["oil_pastel"]
    free_letter_papers: list[str] = [
        "plain",
        "lined",
        "ornament",
        "vintage",
        "botanical",
        "postcard",
    ]
    free_tones: list[str] = ["warm", "polite", "casual"]
    free_story_lengths: list[str] = ["short", "standard"]
    private_postscript_requires_pass: bool = True

    # Pass marketing copy shown in the purchase modal.
    pass_title: str = "꿈드림 패스"
    pass_description: str = "프리미엄 카드 디자인을 모두 잠금 해제하고, 마음을 더 예쁘게 전해보세요."
    pass_original_price_label: str = "₩2,900"

    share_base_url: str = "https://kkumdream-backend.fly.dev"
    share_token_default_expire_days: int = 30
    android_package_name: str = "com.kkumdreammobile"
    android_play_store_url: str = (
        "https://play.google.com/store/apps/details?id=com.kkumdreammobile"
    )
    android_app_link_sha256_fingerprints: list[str] = []
    ios_app_store_url: str = "https://apps.apple.com/app/id6775655364"
    ios_app_id: str | None = None
    ios_latest_version: str = "1.3.11"
    ios_min_supported_version: str = "1.0.0"
    ios_update_message: str = "더 안정적인 이용을 위해 최신 버전으로 업데이트해 주세요."

    @computed_field
    @property
    def is_local(self) -> bool:
        return self.environment == "local"

    @computed_field
    @property
    def r2_endpoint_url(self) -> str | None:
        if not self.r2_account_id:
            return None
        return f"https://{self.r2_account_id}.r2.cloudflarestorage.com"

    def validate_production_settings(self) -> None:
        if self.environment != "production":
            return

        missing: list[str] = []
        if not self.app_jwt_secret or self.app_jwt_secret == "change-me-in-production":
            missing.append("APP_JWT_SECRET")
        if not (self.google_play_service_account_json or self.google_play_service_account_file):
            missing.append("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON")
        if not self.google_play_rtdn_audience:
            missing.append("GOOGLE_PLAY_RTDN_AUDIENCE")

        if missing:
            joined = ", ".join(missing)
            raise RuntimeError(f"Production settings are incomplete: {joined}")
        if not (self.apple_sign_in_key_id and self.apple_sign_in_private_key):
            logger.error(
                "APPLE_SIGN_IN_KEY_ID or APPLE_SIGN_IN_PRIVATE_KEY is not set: "
                "deleted accounts keep their Sign in with Apple access"
            )
        if not self.google_web_client_id:
            logger.error(
                "GOOGLE_WEB_CLIENT_ID is not set: Google sign-in accepts tokens issued to any app"
            )


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
