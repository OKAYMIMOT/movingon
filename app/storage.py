import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.config import settings


def client():
    return boto3.client("s3", endpoint_url=settings.s3_endpoint_url, aws_access_key_id=settings.aws_access_key_id, aws_secret_access_key=settings.aws_secret_access_key, region_name=settings.aws_default_region)

def create_presigned_upload_url(
    s3_key: str,
    content_type: str = "video/mp4",
    expires_in: int = 900,
) -> str:
    return client().generate_presigned_url(
        "put_object",
        Params={
            "Bucket": settings.s3_bucket,
            "Key": s3_key,
            "ContentType": content_type,
        },
        ExpiresIn=expires_in,
    )


def delete_object(s3_key: str) -> bool:
    try:
        client().delete_object(Bucket=settings.s3_bucket, Key=s3_key)
        return True
    except (BotoCoreError, ClientError):
        return False


def delete_object_by_url(image_url: str) -> bool:
    """Extract the S3/R2 object key from a stored image_url and delete it."""
    if not image_url or not settings.s3_bucket:
        return False
    marker = f"/{settings.s3_bucket}/"
    if marker in image_url:
        s3_key = image_url.split(marker, 1)[1].split("?", 1)[0]
    else:
        # Fallback for virtual-hosted style URLs: https://<bucket>.<host>/<key>
        parts = image_url.split("://", 1)[-1].split("/", 1)
        if len(parts) < 2:
            return False
        s3_key = parts[1].split("?", 1)[0]
    if not s3_key:
        return False
    return delete_object(s3_key)


def storage_status() -> str:
    try:
        client().head_bucket(Bucket=settings.s3_bucket)
        return "available"
    except (BotoCoreError, ClientError):
        return "unavailable"
