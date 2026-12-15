"""OS Audio API v1. Issues short-lived WebSocket leases to installed audio consumers."""
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import time
import uuid

import os_backend


CAPABILITY = 'audio.transcribe'
API_VERSION = 1


def key():
    path = os.environ.get('LEGO_AUDIO_KEY_FILE') or os.environ.get('LEGO_PERSONAL_AGENT_KEY_FILE')
    if not path or Path(path).stat().st_mode & 0o077:
        raise ValueError('OS Audio API 未配置')
    secret = Path(path).read_bytes().strip()
    if len(secret) < 32:
        raise ValueError('OS Audio API 未配置')
    return secret


def entitlement():
    # Billing can replace this host grant without changing the app or transport contract.
    return os.environ.get('LEGO_AUDIO_ACCESS', 'local-preview') == 'local-preview'


def installed_consumer(connect, app_id):
    data = os_backend.state(connect)
    entry = data['state']['installed'].get(app_id, {})
    return entry.get('enabled') and any(
        release['id'] == entry.get('releaseId') and release['mode'] == 'service'
        and CAPABILITY in release['snapshot'].get('requiredCapabilities', [])
        for release in data['releases']
    )


def issue(connect, app_id):
    if not isinstance(app_id, str) or not installed_consumer(connect, app_id):
        raise ValueError('该应用未获得 OS 音频能力')
    if not entitlement():
        raise ValueError('这台设备的实时转写权益未启用')
    claims = {'v': API_VERSION, 'capability': CAPABILITY, 'appId': app_id,
              'expires': int(time.time()) + 30, 'nonce': str(uuid.uuid4())}
    part = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip('=')
    signature = hmac.new(key(), part.encode(), hashlib.sha256).hexdigest()
    return {'version': API_VERSION, 'lease': part + '.' + signature,
            'endpoint': 'ws://127.0.0.1:8914/audio/transcribe', 'sampleRate': 16000,
            'encoding': 'pcm-s16le', 'channels': 1, 'provider': 'Google Gemini'}


def verify(lease):
    if not entitlement() or not 0 < len(lease) <= 1024:
        raise ValueError('无效的转写凭据')
    part, signature = lease.split('.', 1)
    expected = hmac.new(key(), part.encode(), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise ValueError('无效的转写凭据')
    claims = json.loads(base64.urlsafe_b64decode(part + '=' * (-len(part) % 4)))
    if (claims['v'] != API_VERSION or claims['capability'] != CAPABILITY
            or claims['expires'] <= time.time()):
        raise ValueError('转写凭据已过期或版本不匹配')
    return claims
