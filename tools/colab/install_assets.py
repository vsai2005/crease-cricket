"""Install downloaded Colab GLBs or an Environment A batch and update provenance.

Usage: python tools/colab/install_assets.py <download dir>
"""
import hashlib
import json
from pathlib import Path
import re
import struct
import sys

from bowler_asset import validate_bowler
from job_env_a import METRICS_FILE, OUTPUT_PATHS, source_plan, stadium_metrics

root = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(root / "tools"))
from validate_assets import inspect_asset

src = Path(sys.argv[1])
manifest = root / "assets" / "manifest.json"
entries = json.loads(manifest.read_text(encoding="utf-8"))
by_path = {entry["path"]: entry for entry in entries}


def environment_batch():
    report_path = src / METRICS_FILE
    report_bytes = report_path.read_bytes()
    report = json.loads(report_bytes)
    artifacts = report['artifacts']
    sources = report['sources']
    plan = source_plan()
    if report['job'] != 'env_a' or set(artifacts) != set(OUTPUT_PATHS) or set(sources) != set(plan):
        raise ValueError('Incomplete Environment A report')
    for asset, expected in plan.items():
        source = sources[asset]
        if any(source.get(key) != value for key, value in expected.items()):
            raise ValueError(f'Unexpected provenance for {asset}')
        if source.get('bytes', 0) <= 0 or not re.fullmatch(r'[0-9a-f]{64}', source.get('sha256', '')):
            raise ValueError(f'Missing acquisition hash for {asset}')

    pending = []
    for filename, rel in OUTPUT_PATHS.items():
        entry = artifacts[filename]
        data = (src / filename).read_bytes()
        if entry['path'] != rel or entry['bytes'] != len(data) or entry['sha256'] != hashlib.sha256(data).hexdigest():
            raise ValueError(f'Environment A file differs from report: {filename}')
        if any(source not in sources.values() for source in entry.get('source_assets', [])):
            raise ValueError(f'Unregistered source used by {filename}')
        previous = by_path.get(rel)
        if previous is None:
            entries.append(entry)
        else:
            previous.clear()
            previous.update(entry)
        pending.append((rel, data))

    if stadium_metrics(src / 'stadium.glb') != report['stadium']:
        raise ValueError('Environment A stadium metrics differ from report')
    pending.append(('assets/processing/env-a-metrics.json', report_bytes))

    doc_path = 'docs/ASSET_MANIFEST.md'
    start, end = '<!-- env-a-provenance:start -->', '<!-- env-a-provenance:end -->'
    doc = (root / doc_path).read_text(encoding='utf-8')
    before, marker, rest = doc.partition(start)
    _, close, after = rest.partition(end)
    if not marker or not close:
        raise ValueError('Missing Environment A provenance markers in ASSET_MANIFEST.md')
    table = ['| Input | Licence | Download SHA-256 |', '| --- | --- | --- |']
    for name, info in sources.items():
        table.append(f"| [{name}]({info['source_url']}) | [{info['license']}]({info['license_url']}) | `{info['sha256']}` |")
    section = '\n'.join(table) + '\n\n'
    for preset in ('day', 'night'):
        hdr = artifacts[f'stadium_{preset}.hdr']
        section += f"The 512 × 256 {preset} RGBE sky has SHA-256 `{hdr['sha256']}`.\n\n"
    section += 'The build report records stadium counts and packed texture sizes. [Environment A metrics](../assets/processing/env-a-metrics.json)\n'
    pending.append((doc_path, (before + start + '\n' + section + end + after).encode('utf-8')))
    return pending


# Validate the whole batch before touching the installed files.
pending = []
files = src / 'files.txt'
env_batch = (src / METRICS_FILE).is_file() or (files.is_file() and METRICS_FILE in files.read_text().splitlines())
if env_batch:
    pending = environment_batch()
for glb in [] if env_batch else sorted(src.glob("*.glb")):
    data = glb.read_bytes()
    magic, version, total, length, chunk_type = struct.unpack_from("<4sIII4s", data)
    if (magic, version, total, chunk_type) != (b"glTF", 2, len(data), b"JSON"):
        raise ValueError(f"Invalid GLB: {glb}")
    document = json.loads(data[20:20 + length])
    rel = f"public/assets/{glb.name}"
    entry = by_path.get(rel)
    if glb.name == "bowler.glb":
        validate_bowler(data)
        if entry is not None:
            entry["statistics"] = inspect_asset(glb)
    if entry is not None:
        entry["bytes"] = len(data)
        entry["sha256"] = hashlib.sha256(data).hexdigest()
        if "animations" in entry.get("statistics", {}):
            entry["statistics"]["animations"] = len(document.get("animations", []))
    else:
        print("no manifest entry for", rel)
    pending.append((rel, data))

for rel, data in pending:
    target = root / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    print("installed", Path(rel).name, len(data) // 1024, "KB")
manifest.write_bytes((json.dumps(entries, indent=2) + "\n").encode("utf-8"))
