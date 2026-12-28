"""DataWorks analysis modules with a stable, flat import namespace."""

from pathlib import Path

# Keep existing imports and saved model references independent of file layout.
for _folder in ("statistics", "machine_learning"):
    __path__.append(str(Path(__file__).parent / _folder))
