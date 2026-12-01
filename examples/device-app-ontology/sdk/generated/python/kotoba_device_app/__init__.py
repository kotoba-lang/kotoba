"""Generated from schema 7d3f2f0e6d97d085f83daaf47bd64b7b177fd2027ccb6f70f366b0d918c56dd6 and fixture ed46054657e61250b0402b8d1826ae421becd06b5333ac2c49cbc6be4df786a8."""

from dataclasses import dataclass
from pathlib import Path
import re
import subprocess
from typing import Literal, Tuple, Union, cast

WIRE_VERSION = "device-app-ontology/wire/v0.1"
QueryError = Literal["basis-mismatch", "unknown-version", "invalid-inventory", "unobserved", "incomplete", "invalid-relation", "provenance-mismatch"]
_ERRORS = {"basis-mismatch", "unknown-version", "invalid-inventory", "unobserved", "incomplete", "invalid-relation", "provenance-mismatch"}
_MAX_OUTPUT = 256 * 1024

@dataclass(frozen=True)
class DeviceId:
    value: str

@dataclass(frozen=True)
class ScopeId:
    value: str

@dataclass(frozen=True)
class SnapshotBasis:
    root: str
    snapshot: str
    source: str

@dataclass(frozen=True)
class Provenance:
    sourceBlockCid: str
    path: str
    issuer: str
    device: str
    scope: str
    dataRootCid: str

@dataclass(frozen=True)
class InstalledApp:
    appId: str
    releaseCid: str
    installationId: str
    provenance: Provenance

@dataclass(frozen=True)
class Success:
    apps: Tuple[InstalledApp, ...]


@dataclass(frozen=True)
class Refusal:
    error: QueryError


Result = Union[Success, Refusal]


class TransportError(RuntimeError):
    """The executable or its wire response failed."""


def _cell(value: str) -> str:
    if not re.fullmatch(r"(?:[0-9a-f]{2})*", value):
        raise TransportError("invalid v0.1 response cell")
    return bytes.fromhex(value).decode("utf-8")


def _parse(output: bytes) -> Result:
    lines = output.decode("ascii").split("\n")
    if lines[-1] != "":
        raise TransportError("truncated v0.1 response")
    header = lines[0].split("\t")
    if len(lines) == 2 and header[:2] == [WIRE_VERSION, "error"] and len(header) == 3:
        error = header[2]
        if error in _ERRORS:
            return Refusal(cast(QueryError, error))
    if header != [WIRE_VERSION, "ok"] or len(lines) > 10:
        raise TransportError("unexpected v0.1 response header")
    apps = []
    for line in lines[1:-1]:
        parts = line.split("\t")
        if len(parts) != 10 or parts[0] != "row":
            raise TransportError("invalid v0.1 response row")
        apps.append(InstalledApp(_cell(parts[1]), _cell(parts[2]), _cell(parts[3]), Provenance(_cell(parts[4]), _cell(parts[5]), _cell(parts[6]), _cell(parts[7]), _cell(parts[8]), _cell(parts[9]))))
    return Success(tuple(apps))


class DeviceAppClient:
    def __init__(self, executable: Union[str, Path]):
        self._executable = Path(executable).resolve()

    def installed_apps(self, device: DeviceId, scope: ScopeId, basis: SnapshotBasis) -> Result:
        if not isinstance(device, DeviceId) or not isinstance(scope, ScopeId) or not isinstance(basis, SnapshotBasis):
            raise TypeError("expected DeviceId, ScopeId and SnapshotBasis")
        values = (device.value, scope.value, basis.root, basis.snapshot, basis.source)
        if any(not isinstance(value, str) for value in values):
            raise TypeError("wire arguments must be strings")
        try:
            response = subprocess.run(
                [str(self._executable), "--wire", WIRE_VERSION, *values],
                env={"PATH": "/nonexistent", "LANG": "C", "KEXE_ALLOW": "37,38"},
                stdin=subprocess.DEVNULL, capture_output=True, timeout=15,
            )
            if response.returncode or response.stderr or len(response.stdout) > _MAX_OUTPUT:
                raise TransportError("local native process refused or exceeded bounds")
            return _parse(response.stdout)
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            raise TransportError("local native transport failed") from error
