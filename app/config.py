from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    app_env: str = "development"
    database_url: str = "postgresql+psycopg://movingon:movingon@localhost:5432/movingon"
    redis_url: str = "redis://localhost:6379/0"
    s3_endpoint_url: str | None = None
    s3_bucket: str = "media"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    aws_default_region: str = "us-east-1"
    jwt_secret: str = "dev-secret-change-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440

    def model_post_init(self, __context: object) -> None:
        if self.app_env.lower() != "development" and (
            not self.jwt_secret or self.jwt_secret == "dev-secret-change-in-production"
        ):
            raise ValueError(
                "JWT_SECRET must be set to a strong non-default value when APP_ENV != 'development'."
            )
    stripe_secret_key: str | None = None
    stripe_webhook_secret: str | None = None
    stripe_flat_fee_cents: int = 49900
    stripe_estate_pass_cents: int = 5000
    app_web_url: str = "https://movingon-nine.vercel.app"
    turnstile_secret_key: str | None = None
    register_rate_limit_per_hour: int = 10
    daily_free_ai_cap_cents: int = 2000
    monthly_free_ai_cap_cents: int = 2000
    total_free_ai_cap_cents: int = 2000
    ebay_oauth_token: str | None = None
    meta_graph_token: str | None = None
    sentry_dsn: str | None = None

settings = Settings()
