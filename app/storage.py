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


def storage_status() -> str:
    try:
        client().head_bucket(Bucket=settings.s3_bucket)
        return "available"
    except (BotoCoreError, ClientError):
        return "unavailable"
