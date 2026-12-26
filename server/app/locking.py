import fcntl
from pathlib import Path
from .config import get_settings


def lock_path():
    return Path(get_settings().database_path + ".lock")


def acquire(exclusive=False, nonblocking=False):
    p = lock_path()
    p.parent.mkdir(parents=True, exist_ok=True)
    f = p.open("a+")
    flags = fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH
    if nonblocking:
        flags |= fcntl.LOCK_NB
    try:
        fcntl.flock(f.fileno(), flags)
    except BlockingIOError:
        f.close()
        raise
    return f
