"""Offline contract report. Only local iDrive 7 interface catalogs, no requests."""
import hashlib
import json
from pathlib import Path
import sys

BASE = "de.bmw.infotainment.telematic."
TARGETS = {"ATM2": "ecall.ProvisioningTelematicECU", "MGU": "provisioning.Provisioning"}


def names(fields):
    return [f["name"] for f in fields]


def inspect_file(path):
    data = Path(path).read_bytes()
    obj = json.loads(data.decode("utf-8-sig"))
    interfaces, types = obj["interfaces"], obj["datatypes"]
    info = {"sha256": hashlib.sha256(data).hexdigest(), "interfaces": len(interfaces)}
    for target, suffix in TARGETS.items():
        service = interfaces[BASE + suffix]
        method = service["methods"]["updateProvisioning"]
        info[target] = {"serviceId": service["serviceId"], "methodId": method["methodId"],
                        "inputs": names(method["inputs"]), "outputs": names(method["outputs"])}
    dumm = interfaces[BASE + "dumm.DUMM"]
    methods = dumm["methods"]
    request = types[methods["sendHTTPRequest"]["inputs"][0]["dataRef"]]["members"]
    opts = types[next(x["dataRef"] for x in request if x["name"] == "options")]
    finished = dumm["events"]["transferFinished"]["outputs"]
    response = types[next(x["dataRef"] for x in finished if x["name"] == "responseParameter")]
    info["DUMM"] = {
        "serviceId": dumm["serviceId"], "request": names(request),
        "options": sorted(types[opts["keyDataRef"]]["items"]),
        "response": names(response["members"]),
        "events": {name: names(spec["outputs"]) for name, spec in dumm["events"].items()},
        "outputs": {name: names(methods[name]["outputs"]) for name in ("sendHTTPRequest", "startHTTPTransfer")},
    }
    return info


if __name__ == "__main__":
    if len(sys.argv) < 2:
        raise SystemExit("python audit_dumm.py someip-interfaces.json [other-catalog.json ...]")
    print(json.dumps([inspect_file(f) for f in sys.argv[1:]], indent=2))
