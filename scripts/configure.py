#!/usr/bin/env python3
"""Create local configuration without overwriting existing secrets."""
import os
from pathlib import Path
import secrets

root = Path(__file__).resolve().parent.parent
path = root / '.env'
content = (root / '.env.example').read_text().replace('BOOTSTRAP_TOKEN=\n', f'BOOTSTRAP_TOKEN={secrets.token_urlsafe(48)}\n')
try:
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    raise SystemExit('.env уже существует. Файл не изменён.')
with os.fdopen(fd, 'w') as out:
    out.write(content)
print('Создан .env с приватным случайным BOOTSTRAP_TOKEN. Используйте его при первом запуске.')
