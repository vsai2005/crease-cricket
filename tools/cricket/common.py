"""Shared helpers for headless Blender cricket asset build scripts."""

from __future__ import annotations

import hashlib
import json
import sys
from datetime import date
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
TOOLS_DIR = REPO_ROOT / "tools"
ASSETS_DIR = REPO_ROOT / "assets"
PUBLIC_ASSETS_DIR = REPO_ROOT / "public" / "assets"
MANIFEST_PATH = ASSETS_DIR / "manifest.json"

_UNSET = object()

if str(TOOLS_DIR) not in sys.path:
    sys.path.insert(0, str(TOOLS_DIR))

from validate_assets import inspect_asset  # noqa: E402


def _resolve_repo_file(
    file_path: str | Path,
    *,
    root: Path = REPO_ROOT,
    must_exist: bool = True,
) -> tuple[Path, str]:
    """Resolve a path inside the repository root and return (absolute_path, posix_rel_path)."""
    root_resolved = root.resolve()
    candidate = Path(file_path)
    resolved = candidate.resolve() if candidate.is_absolute() else (root_resolved / candidate).resolve()
    if not resolved.is_relative_to(root_resolved):
        raise ValueError(f"Path escapes repository root: {file_path}")
    if must_exist and not resolved.is_file():
        raise FileNotFoundError(f"Missing file: {file_path}")
    return resolved, resolved.relative_to(root_resolved).as_posix()


def export_scene_glb(
    output_path: str | Path,
    *,
    use_selection: bool = False,
    export_animations: bool = True,
    export_apply: bool = False,
    **extra_options: Any,
) -> Path:
    """Export the current Blender scene (or selection) to a binary glTF (.glb) file."""
    import bpy

    candidate = Path(output_path)
    target = candidate.resolve() if candidate.is_absolute() else (REPO_ROOT / candidate).resolve()
    if target.suffix.lower() != ".glb":
        raise ValueError(f"Output path must have a .glb extension: {output_path}")
    target.parent.mkdir(parents=True, exist_ok=True)

    options: dict[str, Any] = {
        "filepath": str(target),
        "export_format": "GLB",
        "export_yup": True,
        "export_animations": export_animations,
        "export_texcoords": True,
        "export_normals": True,
        "export_image_format": "AUTO",
        "export_keep_originals": False,
    }
    if use_selection:
        options["use_selection"] = True
    if export_apply:
        options["export_apply"] = True
    options.update(extra_options)

    status = bpy.ops.export_scene.gltf(**options)
    if status != {"FINISHED"} or not target.is_file():
        raise RuntimeError(f"Blender GLB export failed for {target}: {status}")
    return target


def file_bytes_and_sha256(file_path: str | Path) -> dict[str, int | str]:
    """Return exact byte length and lowercase SHA-256 hex digest for a file."""
    candidate = Path(file_path)
    if not candidate.is_absolute() and not candidate.exists():
        candidate = REPO_ROOT / candidate
    resolved = candidate.resolve()
    if not resolved.is_file():
        raise FileNotFoundError(f"Cannot hash missing file: {file_path}")
    with resolved.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    return {
        "bytes": resolved.stat().st_size,
        "sha256": digest,
    }


def _normalize_file_records(
    records: list[str | Path | dict[str, Any]],
    root: Path,
) -> list[dict[str, Any]]:
    """Normalize manifest file sub-records (originals or local_copies) with size and SHA-256."""
    normalized: list[dict[str, Any]] = []
    for item in records:
        if isinstance(item, (str, Path)):
            resolved, rel_path = _resolve_repo_file(item, root=root, must_exist=True)
            normalized.append({"path": rel_path, **file_bytes_and_sha256(resolved)})
        elif isinstance(item, dict):
            raw_path = item.get("path")
            if not isinstance(raw_path, str) or not raw_path.strip():
                raise ValueError(f"File record missing valid 'path': {item!r}")
            resolved, rel_path = _resolve_repo_file(raw_path, root=root, must_exist=True)
            if "bytes" in item and "sha256" in item:
                normalized.append({
                    "path": rel_path,
                    "bytes": item["bytes"],
                    "sha256": item["sha256"],
                })
            else:
                normalized.append({"path": rel_path, **file_bytes_and_sha256(resolved)})
        else:
            raise TypeError(f"Unsupported file record type: {type(item).__name__}")
    return normalized


def upsert_manifest_entry(
    asset_id: str,
    path: str | Path,
    *,
    category: str | None = None,
    author: str | None = None,
    license: str | None = None,
    source_url: str | None = None,
    format: str | None = None,
    modifications: str | None = None,
    status: str | None = None,
    acquired: str | None = None,
    attribution: str | None = None,
    license_path: str | Path | None | object = _UNSET,
    license_url: str | None | object = _UNSET,
    downloaded_from: str | None | object = _UNSET,
    source_asset_id: str | None | object = _UNSET,
    originals: list[str | Path | dict[str, Any]] | None | object = _UNSET,
    local_copies: list[str | Path | dict[str, Any]] | None | object = _UNSET,
    extra: dict[str, Any] | None = None,
    manifest_path: str | Path = MANIFEST_PATH,
    root: Path = REPO_ROOT,
) -> dict[str, Any]:
    """Add or update a single entry in assets/manifest.json matching existing schema and validator checks."""
    if not isinstance(asset_id, str) or not asset_id.strip():
        raise ValueError(f"Invalid asset_id: {asset_id!r}")

    manifest_file = Path(manifest_path)
    if not manifest_file.is_absolute():
        manifest_file = (root / manifest_file).resolve()
    entries = json.loads(manifest_file.read_text(encoding="utf-8"))
    if not isinstance(entries, list):
        raise ValueError(f"Manifest must contain a JSON array: {manifest_file}")

    existing_index = next(
        (
            idx
            for idx, item in enumerate(entries)
            if isinstance(item, dict) and item.get("asset_id") == asset_id
        ),
        None,
    )
    existing: dict[str, Any] = entries[existing_index] if existing_index is not None else {}

    resolved, rel_path = _resolve_repo_file(path, root=root, must_exist=True)
    file_info = file_bytes_and_sha256(resolved)
    ext = resolved.suffix.lower()
    inferred_format = {
        ".glb": "GLB",
        ".gltf": "glTF",
        ".png": "PNG",
    }.get(ext, resolved.suffix.lstrip(".").upper() or "BINARY")

    resolved_category = category if category is not None else existing.get("category")
    resolved_author = author if author is not None else existing.get("author", "CREASE project")
    resolved_license = license if license is not None else existing.get("license", "Original project procedural work")
    resolved_source_url = source_url if source_url is not None else existing.get("source_url", "tools/cricket/build_all.py")
    resolved_format = format if format is not None else existing.get("format", inferred_format)
    resolved_modifications = (
        modifications
        if modifications is not None
        else existing.get("modifications", "Generated procedurally by tools/cricket build harness")
    )
    resolved_status = (
        status
        if status is not None
        else existing.get("status", "built by headless Blender harness, structurally verified")
    )
    resolved_acquired = acquired if acquired is not None else existing.get("acquired", date.today().isoformat())
    resolved_attribution = (
        attribution
        if attribution is not None
        else existing.get("attribution", "Original CREASE procedural cricket kit")
    )

    required_fields = {
        "asset_id": asset_id,
        "category": resolved_category,
        "author": resolved_author,
        "license": resolved_license,
        "source_url": resolved_source_url,
        "modifications": resolved_modifications,
        "status": resolved_status,
    }
    for field_name, field_value in required_fields.items():
        if not isinstance(field_value, str) or not field_value.strip():
            raise ValueError(f"Manifest entry '{asset_id}' missing required field '{field_name}'")

    entry: dict[str, Any] = {
        "asset_id": asset_id,
        "category": resolved_category,
        "author": resolved_author,
        "license": resolved_license,
        "source_url": resolved_source_url,
        "format": resolved_format,
        "modifications": resolved_modifications,
        "status": resolved_status,
        "path": rel_path,
        "bytes": file_info["bytes"],
        "sha256": file_info["sha256"],
    }
    if resolved_acquired:
        entry["acquired"] = resolved_acquired

    if downloaded_from is _UNSET:
        if "downloaded_from" in existing:
            entry["downloaded_from"] = existing["downloaded_from"]
    elif downloaded_from is not None:
        entry["downloaded_from"] = downloaded_from

    if license_url is _UNSET:
        if "license_url" in existing:
            entry["license_url"] = existing["license_url"]
    elif license_url is not None:
        entry["license_url"] = license_url

    if license_path is _UNSET:
        if "license_path" in existing:
            entry["license_path"] = existing["license_path"]
    elif license_path is not None:
        _, rel_license_path = _resolve_repo_file(license_path, root=root, must_exist=True)
        entry["license_path"] = rel_license_path

    if resolved_attribution:
        entry["attribution"] = resolved_attribution

    if source_asset_id is _UNSET:
        if "source_asset_id" in existing:
            entry["source_asset_id"] = existing["source_asset_id"]
    elif source_asset_id is not None:
        entry["source_asset_id"] = source_asset_id

    if originals is _UNSET:
        if "originals" in existing:
            entry["originals"] = existing["originals"]
    elif originals is not None:
        entry["originals"] = _normalize_file_records(originals, root)

    if local_copies is _UNSET:
        if "local_copies" in existing:
            matching_copies = [
                copy
                for copy in existing["local_copies"]
                if isinstance(copy, dict) and copy.get("sha256") == file_info["sha256"]
            ]
            if matching_copies:
                entry["local_copies"] = matching_copies
    elif local_copies is not None:
        entry["local_copies"] = _normalize_file_records(local_copies, root)

    if ext in (".glb", ".gltf"):
        entry["statistics"] = inspect_asset(resolved, allow_external=(ext == ".gltf"))

    if extra:
        entry.update(extra)

    if existing_index is not None:
        entries[existing_index] = entry
    else:
        entries.append(entry)

    manifest_file.write_text(json.dumps(entries, indent=2) + "\n", encoding="utf-8")
    return entry
