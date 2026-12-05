from dataclasses import asdict
import json
from pathlib import Path
import sys

from kotoba_device_app import DeviceAppClient, DeviceId, Refusal, ScopeId, SnapshotBasis


def main():
    executable, device_id, scope_id, root, snapshot, source = sys.argv[1:]
    client = DeviceAppClient(executable)
    basis = SnapshotBasis(root, Path(snapshot).read_bytes().decode("utf-8"),
                          Path(source).read_bytes().decode("utf-8"))
    scope = ScopeId(scope_id)
    if device_id == "--wrong-type":
        try:
            client.installed_apps(scope, scope, basis)
        except TypeError:
            print("PASS_PYTHON_WRONG_TYPE")
            return
        raise AssertionError("ScopeId accepted as DeviceId")
    result = client.installed_apps(DeviceId(device_id), scope, basis)
    print(json.dumps({"error": result.error} if isinstance(result, Refusal)
                     else {"ok": [asdict(app) for app in result.apps]}))


if __name__ == "__main__":
    main()
