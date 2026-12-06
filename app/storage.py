import boto3
from botocore.exceptions import BotoCoreError, ClientError

from app.config import settings


def client():
    return boto3.client("s3", endpoint_url=settings.s3_endpoint_url, aws_access_key_id=settings.aws_access_key_id, aws_secret_access_key=settings.aws_secret_access_key, region_name=settings.aws_default_region)

def storage_status() -> str:
    try:
        client().head_bucket(Bucket=settings.s3_bucket)
        return "available"
    except (BotoCoreError, ClientError):
        return "unavailable"
