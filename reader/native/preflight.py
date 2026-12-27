"""Check the pinned Linux host and optionally load the runtime without any weights."""
import os
from pathlib import Path
import sys
import sysconfig


def host():
    if (sys.implementation.name != "cpython" or sys.version_info[:2] != (3, 14)
            or sysconfig.get_config_var("Py_GIL_DISABLED")):
        sys.exit("Use standard GIL CPython 3.14 as python3")
    if sys.flags.optimize:
        sys.exit("Enable Python assertions: unset PYTHONOPTIMIZE")
    if sys.flags.safe_path:
        sys.exit("Unset PYTHONSAFEPATH so the evaluation scripts can import their local modules")
    if sys.platform != "linux" or os.uname().machine != "x86_64" or sys.maxsize < 2**32:
        sys.exit("Use 64-bit x86 Linux")
    try:
        family, version = (os.confstr("CS_GNU_LIBC_VERSION") or "").split()
        supported = family == "glibc" and tuple(map(int, version.split("."))) >= (2, 28)
    except (AttributeError, OSError, ValueError):
        supported = False
    if not supported:
        sys.exit("The pinned wheels require glibc 2.28 or newer")
    threads = os.environ.get("PATRAM_THREADS") or "6"
    if not threads.isascii() or not threads.isdecimal() or int(threads) < 1:
        sys.exit("PATRAM_THREADS must be a positive integer")


def storage(deps, installed):
    if deps.is_relative_to(Path(__file__).resolve().parents[2]):
        sys.exit("Keep PATRAM_DEPS outside the checkout")
    parent = deps
    while not parent.exists() and parent != parent.parent:
        parent = parent.parent
    if not parent.is_dir() or not os.access(parent, os.R_OK | os.X_OK):
        sys.exit(f"Check access to the dependency directory: {parent}")
    if not installed and not os.access(parent, os.W_OK):
        sys.exit(f"Installing the runtime requires a writable directory: {parent}")
    if os.statvfs(parent).f_flag & os.ST_NOEXEC:
        sys.exit(f"PATRAM_DEPS needs a filesystem that permits execution: {parent}")


def runtime(deps):
    try:
        import ctypes
        import numpy
        from PIL import Image
        import PIL
        import tokenizers

        for package, version in [(numpy, "2.5.5"), (PIL, "13.0.0"), (tokenizers, "0.22.2")]:
            if (package.__version__ != version or
                    not Path(package.__file__).resolve().is_relative_to(deps)):
                raise ValueError(f"Expected {package.__name__} {version} under {deps}")
        Image.new("RGB", (1, 1))
        ctypes.CDLL(str(deps / "affine.so")).affine
    except (ImportError, AttributeError, OSError, ValueError) as error:
        sys.exit(f"Native runtime unavailable: {error}. Run reader/native/setup.sh --evaluation online.")
    print("Verified NumPy, Pillow, tokenizers and affine.so.")


if __name__ == "__main__":
    host()
    path = Path(os.environ["PYTHONPATH"]).resolve()
    offline = sys.argv[1] == "--offline-check"
    storage(path, offline)
    if offline:
        runtime(path)
