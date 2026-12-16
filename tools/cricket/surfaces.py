"""Deterministic procedural PBR surface texture generator for the cricket stadium."""

from __future__ import annotations

import hashlib
import math
import os
import tempfile
from dataclasses import dataclass
from pathlib import Path

import bpy
import numpy as np

try:
    from tools.cricket.common import PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry
    from tools.cricket import stadium
except ImportError:
    from common import PUBLIC_ASSETS_DIR, export_scene_glb, upsert_manifest_entry
    import stadium

DEFAULT_SEED = 20260401
MAX_TEXTURE_EDGE = 2048
MAX_TOTAL_TEXTURE_BYTES = 16 * 1024 * 1024
TEXTURES_DIR = PUBLIC_ASSETS_DIR / "textures"
GRASS_SPAN = 153.0  # Matches the outfield UV box in stadium.py.
SQUARE_COLOR = np.array([0.42, 0.50, 0.25], dtype=np.float32)

REQUIRED_STADIUM_OBJECTS = (
    "Pitch",
    "Outfield",
    "Boundary",
    "AdBoards",
    "SightScreen",
    "Stands",
    "Floodlights",
    "Scoreboard",
)
REQUIRED_STADIUM_MATERIALS = (
    "Stadium_Grass",
    "Stadium_OutfieldApron",
    "Stadium_Pitch",
    "Stadium_Concrete",
    "Stadium_BoundaryRope",
)


@dataclass(frozen=True)
class TextureSpec:
    """Metadata and array descriptor for one generated procedural PNG texture."""

    asset_id: str
    filename: str
    width: int
    height: int
    colorspace: str
    modifications: str


def _periodic_value_noise(
    height: int,
    width: int,
    grid_y: int,
    grid_x: int,
    rng: np.random.Generator,
) -> np.ndarray:
    """Generate seamlessly tileable 2D quintic-interpolated value noise in [0, 1]."""
    grid = rng.random((grid_y, grid_x), dtype=np.float32)

    y = np.linspace(0.0, float(grid_y), height, endpoint=False, dtype=np.float32)
    x = np.linspace(0.0, float(grid_x), width, endpoint=False, dtype=np.float32)

    iy0 = np.floor(y).astype(np.int32) % grid_y
    iy1 = (iy0 + 1) % grid_y
    fy = y - np.floor(y)

    ix0 = np.floor(x).astype(np.int32) % grid_x
    ix1 = (ix0 + 1) % grid_x
    fx = x - np.floor(x)

    sy = fy * fy * fy * (fy * (fy * 6.0 - 15.0) + 10.0)
    sx = fx * fx * fx * (fx * (fx * 6.0 - 15.0) + 10.0)

    v00 = grid[iy0[:, None], ix0[None, :]]
    v10 = grid[iy0[:, None], ix1[None, :]]
    v01 = grid[iy1[:, None], ix0[None, :]]
    v11 = grid[iy1[:, None], ix1[None, :]]

    top = v00 + (v10 - v00) * sx[None, :]
    bot = v01 + (v11 - v01) * sx[None, :]
    return (top + (bot - top) * sy[:, None]).astype(np.float32)


def _periodic_fbm(
    height: int,
    width: int,
    octaves: list[tuple[int, int, float]],
    rng: np.random.Generator,
) -> np.ndarray:
    """Combine multiple periodic value-noise octaves into normalized [0, 1] FBM."""
    acc = np.zeros((height, width), dtype=np.float32)
    total_weight = 0.0
    for grid_y, grid_x, weight in octaves:
        acc += weight * _periodic_value_noise(height, width, grid_y, grid_x, rng)
        total_weight += weight
    if total_weight <= 0.0:
        return acc
    return (acc / np.float32(total_weight)).astype(np.float32)


def _voronoi_edge_distance(
    height: int,
    width: int,
    cells_y: int,
    cells_x: int,
    rng: np.random.Generator,
    warp_y: np.ndarray | None = None,
    warp_x: np.ndarray | None = None,
) -> np.ndarray:
    """Compute Voronoi edge distance (sqrt(d2) - sqrt(d1)) for procedural soil cracks."""
    jitter_y = rng.uniform(0.15, 0.85, size=(cells_y, cells_x)).astype(np.float32)
    jitter_x = rng.uniform(0.15, 0.85, size=(cells_y, cells_x)).astype(np.float32)

    py = np.linspace(0.0, float(cells_y), height, endpoint=False, dtype=np.float32)[:, None]
    px = np.linspace(0.0, float(cells_x), width, endpoint=False, dtype=np.float32)[None, :]

    if warp_y is not None:
        py = (py + warp_y) % np.float32(cells_y)
    if warp_x is not None:
        px = (px + warp_x) % np.float32(cells_x)

    cy = np.floor(py).astype(np.int32)
    cx = np.floor(px).astype(np.int32)

    d1 = np.full((height, width), np.inf, dtype=np.float32)
    d2 = np.full((height, width), np.inf, dtype=np.float32)

    for dy in (-1, 0, 1):
        ny_raw = cy + dy
        ny_idx = ny_raw % cells_y
        for dx in (-1, 0, 1):
            nx_raw = cx + dx
            nx_idx = nx_raw % cells_x
            fy = ny_raw.astype(np.float32) + jitter_y[ny_idx, nx_idx]
            fx = nx_raw.astype(np.float32) + jitter_x[ny_idx, nx_idx]
            dist2 = (fy - py) ** 2 + (fx - px) ** 2
            closer = dist2 < d1
            d2 = np.where(closer, d1, np.minimum(d2, dist2))
            d1 = np.where(closer, dist2, d1)

    return (np.sqrt(d2) - np.sqrt(d1)).astype(np.float32)


def _height_to_normal_rgb(
    height_map: np.ndarray,
    strength: float,
    *,
    tileable: bool = True,
) -> np.ndarray:
    """Convert a scalar heightfield into an OpenGL tangent-space normal RGB map in [0, 1]."""
    if tileable:
        dx = np.float32(0.5 * strength) * (
            np.roll(height_map, -1, axis=1) - np.roll(height_map, 1, axis=1)
        )
        dy = np.float32(0.5 * strength) * (
            np.roll(height_map, -1, axis=0) - np.roll(height_map, 1, axis=0)
        )
    else:
        dy_raw, dx_raw = np.gradient(height_map)
        dx = dx_raw.astype(np.float32) * np.float32(strength)
        dy = dy_raw.astype(np.float32) * np.float32(strength)

    nx = -dx
    ny = -dy
    nz = np.ones_like(dx, dtype=np.float32)
    inv_len = np.float32(1.0) / np.sqrt(nx * nx + ny * ny + nz * nz)

    normal_rgb = np.stack(
        [
            (nx * inv_len) * np.float32(0.5) + np.float32(0.5),
            (ny * inv_len) * np.float32(0.5) + np.float32(0.5),
            (nz * inv_len) * np.float32(0.5) + np.float32(0.5),
        ],
        axis=-1,
    )
    return np.clip(normal_rgb, 0.0, 1.0).astype(np.float32)


def _smoothstep(edge0: float, edge1: float, value: np.ndarray) -> np.ndarray:
    """Hermite smoothstep clamped to [0, 1]."""
    t = np.clip((value - np.float32(edge0)) / np.float32(edge1 - edge0), 0.0, 1.0)
    return (t * t * (np.float32(3.0) - np.float32(2.0) * t)).astype(np.float32)


def _read_scan(asset: str, channel: str) -> np.ndarray | None:
    directory = os.environ.get("CREASE_ENV_A_SCANS")
    if directory is None:
        return None  # Standalone procedural builds remain usable without an acquisition job.
    path = Path(directory) / f"{asset}_{channel}.png"
    image = bpy.data.images.load(str(path), check_existing=False)
    try:
        image.colorspace_settings.name = "Non-Color"
        width, height = image.size
        pixels = np.empty(width * height * 4, dtype=np.float32)
        image.pixels.foreach_get(pixels)
        return pixels.reshape(height, width, 4)[:, :, :3].copy()
    finally:
        bpy.data.images.remove(image)


def _sample_tile(image: np.ndarray, u: np.ndarray, v: np.ndarray) -> np.ndarray:
    """Sample a repeating scan at texel centres, with linear interpolation at tile seams."""
    h, w = image.shape[:2]
    x, y = u * w - .5, v * h - .5
    left, bottom = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = (x - left).astype(np.float32)[..., None], (y - bottom).astype(np.float32)[..., None]
    a, b = left % w, (left + 1) % w
    c, d = bottom % h, (bottom + 1) % h
    return (image[c, a] * (1 - fx) + image[c, b] * fx) * (1 - fy) + (image[d, a] * (1 - fx) + image[d, b] * fx) * fy


def _scan_at_size(asset: str, channel: str, u: np.ndarray, v: np.ndarray) -> np.ndarray | None:
    scan = _read_scan(asset, channel)
    return _sample_tile(scan, u, v) if scan is not None else None


def _mix_normals(base: np.ndarray, scan: np.ndarray, scale: float) -> np.ndarray:
    normal = base * 2 - 1
    normal[..., :2] += (scan[..., :2] * 2 - 1) * scale
    normal /= np.linalg.norm(normal, axis=-1, keepdims=True)
    return normal * .5 + .5


def _generate_grass_maps(seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Bake the grass macro atlas and create two reusable 2 m blade-detail maps."""
    rng = np.random.default_rng(seed + 101)

    h = w = 2048
    axis = ((np.arange(w, dtype=np.float32) + .5) / w - .5) * GRASS_SPAN
    x, y = axis[None, :], axis[:, None]
    stripe_mask = _smoothstep(-.25, .25, np.sin((x + GRASS_SPAN / 2) * np.float32(math.pi / 4.4)))

    macro_patch = _periodic_fbm(
        h,
        w,
        [(6, 6, 0.55), (17, 17, 0.30), (42, 42, 0.15)],
        rng,
    )
    light = np.array([.36, .49, .23], dtype=np.float32)
    dark = np.array([.29, .405, .18], dtype=np.float32)
    grass_rgb = dark + (light - dark) * stripe_mask[..., None] + (macro_patch[..., None] - .5) * .11

    cross = np.sin(y * np.float32(math.pi/5.6))
    collar = _smoothstep(.944,.996,np.hypot(x/stadium.OVAL_RX,y/stadium.OVAL_RY))
    grass_rgb += (.012*cross+.022*(macro_patch-.5))[...,None]
    grass_rgb += (np.array([.31,.432,.205]) - grass_rgb)*collar[...,None]*.91

    # One surface at Z=0: the 28 x 24 m table reads from the baked colour transition.
    edge = np.maximum(np.abs(x) - 14, np.abs(y) - 12) + (macro_patch - .5) * .25
    square = 1 - _smoothstep(-.7, 0, edge)
    strip_dist = np.abs(np.abs(x) - np.round(np.abs(x) / 3.12) * 3.12)
    dormant = (1 - _smoothstep(1.10, 1.48, strip_dist)) * _smoothstep(1.93, 2.4, np.abs(x))
    dormant = dormant * (1 - _smoothstep(9.9, 11.4, np.abs(y)))
    square_rgb = SQUARE_COLOR + (macro_patch[..., None] - .5) * .055 + dormant[..., None] * np.array([.045, .013, .009], np.float32)
    grass_rgb += (square_rgb - grass_rgb) * square[..., None]

    # The straight sides and two semicircles use the same 30-yard radius as the old mesh.
    distance = np.hypot(x, np.maximum(0, np.abs(y) - stadium.PITCH_LENGTH / 2))
    paint = 1 - _smoothstep(.015, .09, np.abs(distance - stadium.CIRCLE_30YD_RADIUS))
    grass_rgb += (np.array([.79, .80, .72], np.float32) - grass_rgb) * paint[..., None] * .9

    # 2. Matching tileable grass blade normal map (512x512).
    nh, nw = 512, 512
    tuft_height = _periodic_fbm(
        nh,
        nw,
        [(16, 16, 0.28), (48, 48, 0.32), (128, 128, 0.25), (256, 256, 0.15)],
        rng,
    )
    fine_blades = rng.normal(0.5, 0.14, size=(nh, nw)).astype(np.float32)
    blade_height = np.clip(
        tuft_height * np.float32(0.62) + fine_blades * np.float32(0.38),
        0.0,
        1.0,
    ).astype(np.float32)
    grass_normal = _height_to_normal_rgb(blade_height, strength=2.3, tileable=True)
    uv = (np.arange(nw, dtype=np.float32) + .5) / nw
    color_scan = _scan_at_size("Grass001", "Color", uv[None, :], uv[:, None])
    normal_scan = _scan_at_size("Grass001", "NormalGL", uv[None, :], uv[:, None])
    if normal_scan is not None:
        grass_normal = _mix_normals(grass_normal, normal_scan, .35)
    blade_color = (blade_height[..., None] - .5) if color_scan is None else (color_scan - color_scan.mean(axis=(0, 1)))
    detail_color = np.broadcast_to(.735 + blade_color * .85, (nh, nw, 3)).copy()
    return np.clip(grass_rgb, 0, 1), grass_normal, np.clip(detail_color, 0, 1)


def _generate_pitch_maps(seed: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Bake pitch albedo, tangent normals and roughness with flush painted creases."""
    rng = np.random.default_rng(seed + 202)
    h, w = 2048, 1024

    v = (np.arange(h, dtype=np.float32)[:, None] + .5) / h
    u = (np.arange(w, dtype=np.float32)[None, :] + .5) / w
    x = (u - .5) * stadium.PITCH_PAINT_WIDTH
    y = (v - .5) * stadium.PITCH_LENGTH
    ax, ay = np.abs(x), np.abs(y)

    soil_fbm = _periodic_fbm(
        h,
        w,
        [(12, 6, 0.40), (32, 16, 0.32), (80, 40, 0.18), (192, 96, 0.10)],
        rng,
    )
    fine_grit = _periodic_value_noise(h, w, 256, 128, rng)
    warp_y = (_periodic_value_noise(h, w, 24, 12, rng) - np.float32(0.5)) * np.float32(1.4)
    warp_x = (_periodic_value_noise(h, w, 24, 12, rng) - np.float32(0.5)) * np.float32(0.9)

    # Two-scale Voronoi crack network.
    # Graphics V2: real pitches show FINE hairline cracks in dry patches, not 15 cm 'mud tile' cells (40x20 cells,
    # 88 % darkening everywhere read as dried mud tiles in game).
    primary_edge = _voronoi_edge_distance(h, w, 85, 38, rng, warp_y=warp_y, warp_x=warp_x)
    hairline_edge = _voronoi_edge_distance(h, w, 150, 64, rng, warp_y=warp_y * np.float32(1.4), warp_x=warp_x * np.float32(1.4))

    primary_cracks = (np.float32(1.0) - _smoothstep(0.004, 0.022, primary_edge)) * np.float32(0.7)
    hairline_cracks = (np.float32(1.0) - _smoothstep(0.003, 0.016, hairline_edge)) * np.float32(0.35)

    # Worn footmark & scuff zones around popping creases (v ~ 0.06 & 0.94 -> 0.04..0.20, 0.80..0.96)
    # plus lighter good-length bounce wear bands (v ~ 0.31 & 0.69).
    u_center = np.exp(-((u - np.float32(0.50)) / np.float32(0.23)) ** 2).astype(np.float32)
    u_wide = np.exp(-((u - np.float32(0.50)) / np.float32(0.32)) ** 2).astype(np.float32)

    south_crease_wear = np.exp(-((v - np.float32(0.115)) / np.float32(0.055)) ** 2).astype(np.float32) * u_wide
    north_crease_wear = np.exp(-((v - np.float32(0.885)) / np.float32(0.055)) ** 2).astype(np.float32) * u_wide
    south_bounce_wear = np.exp(-((v - np.float32(0.315)) / np.float32(0.055)) ** 2).astype(np.float32) * u_center * np.float32(0.65)
    north_bounce_wear = np.exp(-((v - np.float32(0.685)) / np.float32(0.055)) ** 2).astype(np.float32) * u_center * np.float32(0.65)

    scuff_mod = _periodic_fbm(h, w, [(28, 14, 0.6), (64, 32, 0.4)], rng)
    crease_wear = np.clip(
        (south_crease_wear + north_crease_wear + south_bounce_wear + north_bounce_wear)
        * (np.float32(0.55) + np.float32(0.80) * scuff_mod),
        0.0,
        1.0,
    ).astype(np.float32)

    # Cracks intensify in the dry center strip and around worn crease patches.
    dry_strip = np.exp(-((u - np.float32(0.50)) / np.float32(0.38)) ** 2).astype(np.float32)
    dry_patches = _smoothstep(0.42, 0.70, soil_fbm)  # cracks open only where the surface has dried out
    crack_intensity = np.clip(
        np.maximum(primary_cracks, hairline_cracks)
        * (np.float32(0.15) + np.float32(0.85) * dry_patches)
        * (np.float32(0.35) + np.float32(0.40) * dry_strip + np.float32(0.45) * crease_wear),
        0.0,
        1.0,
    ).astype(np.float32)

    grass_fringe = _smoothstep(1.47, 1.9, ax + (soil_fbm - .5) * .12)

    clay_base = np.array([0.775, 0.656, 0.495], dtype=np.float32)[None, None, :]
    worn_earth = np.array([0.51, 0.42, 0.30], dtype=np.float32)[None, None, :]
    crack_dark = np.array([0.27, 0.21, 0.15], dtype=np.float32)[None, None, :]
    soil_delta = (soil_fbm - np.float32(0.5)) * np.float32(0.11) + (fine_grit - np.float32(0.5)) * np.float32(0.05)
    rolled = np.sin(x * np.float32(math.tau / .46) + (soil_fbm - .5) * .5)
    soil_delta += rolled * .017
    clay_scan = _scan_at_size("Ground037", "Color", x / 2, y / 2)
    pitch_rgb = np.clip(clay_base + soil_delta[:, :, None], 0.0, 1.0)
    if clay_scan is not None:
        pitch_rgb += (clay_scan - clay_scan.mean(axis=(0, 1))) * .30
    pitch_rgb = pitch_rgb * (np.float32(1.0) - crease_wear[:, :, None] * np.float32(0.75)) + (
        worn_earth * (crease_wear[:, :, None] * np.float32(0.75))
    )
    pitch_rgb = pitch_rgb * (np.float32(1.0) - crack_intensity[:, :, None] * np.float32(0.6)) + (
        crack_dark * (crack_intensity[:, :, None] * np.float32(0.6))
    )
    pitch_rgb = np.clip(pitch_rgb, 0.0, 1.0).astype(np.float32)

    # Aligned heightfield for pitch normal map.
    pitch_height = np.clip(
        np.float32(0.68)
        + (soil_fbm - np.float32(0.5)) * np.float32(0.18)
        + (fine_grit - np.float32(0.5)) * np.float32(0.10)
        - crease_wear * np.float32(0.22)
        - crack_intensity * np.float32(0.42),
        0.0,
        1.0,
    ).astype(np.float32)
    # Live grass cover: a faint green tint away from the worn areas (a prepared pitch is straw with some green).
    cover = (np.float32(0.10) + np.float32(0.10) * soil_fbm) * (np.float32(1.0) - crease_wear)
    pitch_rgb = np.clip(pitch_rgb * (np.float32(1.0) - cover[:, :, None]) + np.array([0.46, 0.52, 0.30], dtype=np.float32)[None, None, :] * cover[:, :, None], 0.0, 1.0).astype(np.float32)
    # End wear stays as fine grit in the PBR response, even when the clay albedo is strongly lit.
    guard = np.exp(-((ay - 9.07) / .25) ** 2 - (ax / .32) ** 2)
    landing = np.exp(-((ay - 7.65) / .94) ** 2 - ((ax - .59) / .27) ** 2) * scuff_mod
    dusty = np.clip(crease_wear * .64 + guard * .55 + landing * .68, 0, 1)
    # Interrupted heel and toe gouges concentrated around each landing line.
    for sign in [-1,1]:
        for i in range(26):
            cx = rng.choice([-.57,.54]) + rng.normal(0,.128)
            cy = sign*rng.normal(8.23,.49)
            dx,dy = x-cx,y-cy
            mark = np.exp(-((dx+.21*dy)/.058)**2-(dy/.129)**2)*(.33+.67*fine_grit)
            dusty = np.minimum(1,dusty+mark)
            pitch_height -= .14*mark
            pitch_rgb *= (1-.19*mark)[...,None]
    pitch_rgb *= (1 - dusty * .17)[..., None]
    roughness = .67 + dusty * .29 + rolled * .019
    rough_scan = _scan_at_size("Ground037", "Roughness", x / 2, y / 2)
    if rough_scan is not None:
        roughness += (rough_scan[..., 0] - rough_scan[..., 0].mean()) * .12

    pitch_rgb += (SQUARE_COLOR - pitch_rgb) * grass_fringe[..., None]
    roughness += (.87 - roughness) * grass_fringe
    # Anti-alias the 50 mm paint in physical units at the texture's asymmetric texel size.
    half_px_x, half_px_y = stadium.PITCH_PAINT_WIDTH / w / 2, stadium.PITCH_LENGTH / h / 2

    def line(distance: np.ndarray, width: float, half_texel: float) -> np.ndarray:
        return 1 - _smoothstep(width / 2 - half_texel, width / 2 + half_texel, distance)

    paint = line(np.abs(ay - stadium.POPPING_CREASE_Y), .05, half_px_y) * (ax <= 1.83)
    bowling = line(np.abs(ay - stadium.BOWLING_CREASE_Y), .05, half_px_y) * (ax <= stadium.RETURN_CREASE_X)
    returns = line(np.abs(ax - stadium.RETURN_CREASE_X), .05, half_px_x)
    guides = line(np.abs(ax - stadium.WIDE_GUIDE_X), .04, half_px_x)
    paint = np.maximum(paint, np.maximum(bowling, np.maximum(returns, guides) * (ay >= stadium.POPPING_CREASE_Y)))
    paint *= 1 - np.clip(dusty * (.10 + .24 * fine_grit), 0, .32)
    pitch_rgb += (np.array([.91, .90, .865], np.float32) - pitch_rgb) * paint[..., None]
    roughness += (.9 - roughness) * paint
    for stump in (-stadium.STUMP_SPACING, 0, stadium.STUMP_SPACING):
        hole = 1 - _smoothstep(.013, .023, np.hypot(x - stump, ay - stadium.BOWLING_CREASE_Y))
        pitch_rgb += (np.array([.21, .17, .13], np.float32) - pitch_rgb) * hole[..., None]
        pitch_height -= hole * .12
    pitch_normal = _height_to_normal_rgb(pitch_height, strength=2.1, tileable=False)
    clay_normal = _scan_at_size("Ground037", "NormalGL", x / 2, y / 2)
    if clay_normal is not None:
        pitch_normal = _mix_normals(pitch_normal, clay_normal, .25)
    rough_rgb = np.repeat(np.clip(roughness, .55, 1)[..., None], 3, axis=-1)
    return np.clip(pitch_rgb, 0, 1), pitch_normal, rough_rgb


def _generate_concrete_maps(seed: int) -> tuple[np.ndarray, np.ndarray]:
    """Generate 512x512 tileable architectural concrete color and normal maps for the stands."""
    rng = np.random.default_rng(seed + 303)
    h, w = 512, 512

    mottle = _periodic_fbm(
        h,
        w,
        [(4, 4, 0.35), (12, 12, 0.30), (32, 32, 0.20), (96, 96, 0.15)],
        rng,
    )
    aggregate = _periodic_value_noise(h, w, 192, 192, rng)
    streaks = _periodic_value_noise(h, w, 4, 48, rng)

    # Cast-concrete formwork panel joints (4 horizontal tiers x 2 vertical seams).
    y_idx = np.arange(h, dtype=np.int32)[:, None]
    x_idx = np.arange(w, dtype=np.int32)[None, :]
    h_seam = ((y_idx % 128) <= 1).astype(np.float32)
    v_seam = ((x_idx % 256) <= 1).astype(np.float32)
    seam_mask = np.maximum(h_seam, v_seam)

    # Tie-rod dimples centered inside each cast panel.
    py = ((y_idx % 128) - 64).astype(np.float32)
    px = ((x_idx % 256) - 64).astype(np.float32)
    px_alt = ((x_idx % 256) - 192).astype(np.float32)
    dimple = np.maximum(
        np.exp(-(py * py + px * px) / np.float32(22.0)),
        np.exp(-(py * py + px_alt * px_alt) / np.float32(22.0)),
    ).astype(np.float32)

    base = np.array([0.29, 0.34, 0.41], dtype=np.float32)[None, None, :]
    tone_shift = (mottle - np.float32(0.5)) * np.float32(0.11) + (streaks - np.float32(0.5)) * np.float32(0.04)
    grit_shift = (aggregate - np.float32(0.5)) * np.float32(0.05)

    concrete_rgb = np.clip(base + tone_shift[:, :, None] + grit_shift[:, :, None], 0.0, 1.0)
    concrete_rgb *= np.float32(1.0) - seam_mask[:, :, None] * np.float32(0.32)
    concrete_rgb *= np.float32(1.0) - dimple[:, :, None] * np.float32(0.18)
    concrete_rgb = np.clip(concrete_rgb, 0.0, 1.0).astype(np.float32)

    concrete_height = np.clip(
        np.float32(0.65)
        + (mottle - np.float32(0.5)) * np.float32(0.16)
        + (aggregate - np.float32(0.5)) * np.float32(0.14)
        - seam_mask * np.float32(0.34)
        - dimple * np.float32(0.22),
        0.0,
        1.0,
    ).astype(np.float32)
    concrete_normal = _height_to_normal_rgb(concrete_height, strength=2.6, tileable=True)
    return concrete_rgb, concrete_normal


def _generate_apron_color(grass: np.ndarray) -> np.ndarray:
    """Continue the same turf pattern across the rope, fading into the perimeter."""
    size = 512
    block = grass.shape[0] // size
    apron = grass.reshape(size, block, size, block, 3).mean(axis=(1, 3))
    axis = ((np.arange(size, dtype=np.float32) + .5) / size - .5) * GRASS_SPAN
    radius = np.hypot(axis[None, :] / stadium.OVAL_RX, axis[:, None] / stadium.OVAL_RY)
    return apron * (1 - .24 * _smoothstep(1.005, 1.095, radius))[..., None]


def _generate_boundary_color(seed: int) -> np.ndarray:
    """Generate 512x512 high-contrast braided white boundary rope texture with Horizon bands."""
    rng = np.random.default_rng(seed + 505)
    h, w = 512, 512

    u = np.linspace(0.0, 1.0, w, endpoint=False, dtype=np.float32)[None, :]
    v = np.linspace(0.0, 1.0, h, endpoint=False, dtype=np.float32)[:, None]

    # Diagonal braided rope strands repeating cleanly across [0, 1].
    strand_a = np.sin(np.float32(math.tau) * (u * np.float32(4.0) + v * np.float32(6.0)))
    strand_b = np.sin(np.float32(math.tau) * (u * np.float32(4.0) - v * np.float32(6.0)))
    weave = np.float32(0.5) + np.float32(0.25) * strand_a + np.float32(0.25) * strand_b
    fiber_noise = _periodic_value_noise(h, w, 64, 64, rng)

    # Crisp Horizon orange/navy accent collar bands every 1/4 UV tile for clear boundary visibility.
    band_phase = (u * np.float32(2.0)) % np.float32(1.0)
    orange_band = ((band_phase >= 0.05) & (band_phase <= 0.14)).astype(np.float32)
    navy_trim = (((band_phase >= 0.03) & (band_phase < 0.05)) | ((band_phase > 0.14) & (band_phase <= 0.16))).astype(
        np.float32
    )

    white_rope = np.array([0.95, 0.96, 0.98], dtype=np.float32)[None, None, :]
    orange_col = np.array([0.96, 0.48, 0.10], dtype=np.float32)[None, None, :]
    navy_col = np.array([0.07, 0.12, 0.22], dtype=np.float32)[None, None, :]

    rope_rgb = np.broadcast_to(white_rope, (h, w, 3)).copy()
    rope_rgb = rope_rgb * (np.float32(1.0) - orange_band[:, :, None]) + orange_col * orange_band[:, :, None]
    rope_rgb = rope_rgb * (np.float32(1.0) - navy_trim[:, :, None]) + navy_col * navy_trim[:, :, None]

    shade = np.float32(0.86) + weave * np.float32(0.14) + (fiber_noise - np.float32(0.5)) * np.float32(0.04)
    return np.clip(rope_rgb * shade[:, :, None], 0.0, 1.0).astype(np.float32)


TEXTURE_SPECS: tuple[TextureSpec, ...] = (
    TextureSpec(
        asset_id="stadium-grass-color",
        filename="stadium_grass_color.png",
        width=2048,
        height=2048,
        colorspace="sRGB",
        modifications="World-scale turf atlas with 2.8 m mowing bands, dormant strips, cricket square and painted 30-yard oval",
    ),
    TextureSpec(
        asset_id="stadium-grass-normal",
        filename="stadium_grass_normal.png",
        width=512,
        height=512,
        colorspace="Non-Color",
        modifications="Repeating 2 m tangent-space grass blade normal map",
    ),
    TextureSpec(
        asset_id="stadium-grass-detail-color",
        filename="stadium_grass_detail_color.png",
        width=512,
        height=512,
        colorspace="sRGB",
        modifications="Repeating 2 m grass albedo modulation with neutral average",
    ),
    TextureSpec(
        asset_id="stadium-pitch-color",
        filename="stadium_pitch_color.png",
        width=1024,
        height=2048,
        colorspace="sRGB",
        modifications="Rolled clay albedo with hairline cracks, guard and landing wear, painted creases and flush stump sockets",
    ),
    TextureSpec(
        asset_id="stadium-pitch-normal",
        filename="stadium_pitch_normal.png",
        width=1024,
        height=2048,
        colorspace="Non-Color",
        modifications="Clay tangent-space normal detail aligned with hairline cracks and scuffs",
    ),
    TextureSpec(
        asset_id="stadium-pitch-roughness",
        filename="stadium_pitch_roughness.png",
        width=1024,
        height=2048,
        colorspace="Non-Color",
        modifications="Rolled clay roughness with dustier landing areas and batter guards",
    ),
    TextureSpec(
        asset_id="stadium-concrete-color",
        filename="stadium_concrete_color.png",
        width=512,
        height=512,
        colorspace="sRGB",
        modifications="Seeded procedural architectural concrete texture with formwork joints for stadium stands",
    ),
    TextureSpec(
        asset_id="stadium-concrete-normal",
        filename="stadium_concrete_normal.png",
        width=512,
        height=512,
        colorspace="Non-Color",
        modifications="Seeded procedural concrete tangent-space normal map matching stand formwork joints and aggregate",
    ),
    TextureSpec(
        asset_id="stadium-apron-color",
        filename="stadium_apron_color.png",
        width=512,
        height=512,
        colorspace="sRGB",
        modifications="Continuation of the outfield grass atlas with a gradual perimeter fade",
    ),
    TextureSpec(
        asset_id="stadium-boundary-color",
        filename="stadium_boundary_color.png",
        width=512,
        height=512,
        colorspace="sRGB",
        modifications="Seeded procedural braided white boundary rope texture with high-contrast accent bands",
    ),
)


def generate_texture_maps(seed: int = DEFAULT_SEED) -> dict[str, np.ndarray]:
    """Generate all procedural stadium surface RGB float32 arrays deterministically from seed."""
    grass_rgb, grass_normal, grass_detail = _generate_grass_maps(seed)
    pitch_rgb, pitch_normal, pitch_roughness = _generate_pitch_maps(seed)
    concrete_rgb, concrete_normal = _generate_concrete_maps(seed)
    apron_rgb = _generate_apron_color(grass_rgb)
    boundary_rgb = _generate_boundary_color(seed)

    return {
        "stadium_grass_color.png": grass_rgb,
        "stadium_grass_normal.png": grass_normal,
        "stadium_grass_detail_color.png": grass_detail,
        "stadium_pitch_color.png": pitch_rgb,
        "stadium_pitch_normal.png": pitch_normal,
        "stadium_pitch_roughness.png": pitch_roughness,
        "stadium_concrete_color.png": concrete_rgb,
        "stadium_concrete_normal.png": concrete_normal,
        "stadium_apron_color.png": apron_rgb,
        "stadium_boundary_color.png": boundary_rgb,
    }


def _save_rgb_png(
    rgb: np.ndarray,
    output_path: Path,
    temp_name: str,
    colorspace: str,
) -> Path:
    """Write an (H, W, 3) float32 [0, 1] array to an 8-bit PNG using Blender without color transforms."""
    height, width, channels = rgb.shape
    if channels != 3:
        raise ValueError(f"Expected 3 RGB channels, got {channels} for {output_path.name}")
    if max(width, height) > MAX_TEXTURE_EDGE:
        raise ValueError(f"Texture {output_path.name} exceeds {MAX_TEXTURE_EDGE} px: {width}x{height}")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    # Quantize explicitly to 8-bit levels so repeated runs produce identical PNG bytes.
    quantized = np.rint(np.clip(rgb, 0.0, 1.0) * 255.0).astype(np.float32) / np.float32(255.0)
    rgba = np.ones((height, width, 4), dtype=np.float32)
    rgba[:, :, :3] = quantized
    flat = np.ascontiguousarray(rgba).ravel()

    existing = bpy.data.images.get(temp_name)
    if existing is not None:
        bpy.data.images.remove(existing, do_unlink=True)

    image = bpy.data.images.new(
        name=temp_name,
        width=width,
        height=height,
        alpha=False,
        float_buffer=False,
    )
    try:
        image.colorspace_settings.name = colorspace
        image.pixels.foreach_set(flat)
        image.update()
        image.filepath_raw = str(output_path)
        image.file_format = "PNG"
        image.save()
    finally:
        bpy.data.images.remove(image, do_unlink=True)

    if not output_path.is_file():
        raise RuntimeError(f"Blender failed to write texture PNG: {output_path}")
    return output_path


def _load_png_image(png_path: Path, name: str, colorspace: str) -> bpy.types.Image:
    """Load an exported PNG from disk so Blender embeds exact PNG bytes in GLB."""
    existing = bpy.data.images.get(name)
    if existing is not None:
        bpy.data.images.remove(existing, do_unlink=True)

    image = bpy.data.images.load(str(png_path), check_existing=False)
    image.name = name
    image.colorspace_settings.name = colorspace
    return image


def _sha256_file(path: Path) -> str:
    """Compute lowercase SHA-256 hex digest of a file."""
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _verify_determinism(
    seed: int,
    written_paths: dict[str, Path],
    specs_by_name: dict[str, TextureSpec],
) -> None:
    """Regenerate textures with the same seed in a temp directory and assert identical PNG bytes."""
    check_maps = generate_texture_maps(seed=seed)
    with tempfile.TemporaryDirectory(prefix="crease_tex_check_") as tmp_dir:
        tmp_root = Path(tmp_dir)
        for idx, (filename, rgb) in enumerate(check_maps.items()):
            spec = specs_by_name[filename]
            tmp_png = _save_rgb_png(
                rgb,
                tmp_root / filename,
                f"__verify_{idx}_{filename}",
                spec.colorspace,
            )
            if _sha256_file(tmp_png) != _sha256_file(written_paths[filename]):
                raise RuntimeError(f"Non-deterministic PNG bytes detected for {filename} with seed {seed}")


def _ensure_stadium_scene() -> None:
    """Build stadium geometry in the current Blender scene if stadium objects/materials are missing."""
    has_objects = all(bpy.data.objects.get(name) is not None for name in REQUIRED_STADIUM_OBJECTS)
    has_materials = all(bpy.data.materials.get(name) is not None for name in REQUIRED_STADIUM_MATERIALS)
    if has_objects and has_materials:
        return

    try:
        from tools.cricket import stadium
    except ImportError:
        import stadium  # type: ignore[no-redef]

    stadium.build()


def _apply_material_textures(
    mat_name: str,
    *,
    base_color_img: bpy.types.Image | None = None,
    normal_img: bpy.types.Image | None = None,
    roughness_img: bpy.types.Image | None = None,
    normal_strength: float = 0.65,
) -> None:
    """Wire the surface maps into a Principled BSDF stadium material."""
    mat = bpy.data.materials.get(mat_name)
    if mat is None:
        raise KeyError(f"Missing stadium material: {mat_name}")

    if not getattr(mat, "use_nodes", True) or mat.node_tree is None:
        mat.use_nodes = True
    tree = mat.node_tree
    if tree is None:
        raise RuntimeError(f"Material {mat_name} has no node tree")

    bsdf = next((node for node in tree.nodes if node.type == "BSDF_PRINCIPLED"), None)
    if bsdf is None:
        bsdf = tree.nodes.new("ShaderNodeBsdfPrincipled")

    output = next((node for node in tree.nodes if node.type == "OUTPUT_MATERIAL"), None)
    if output is None:
        output = tree.nodes.new("ShaderNodeOutputMaterial")
    if not output.inputs["Surface"].is_linked:
        tree.links.new(bsdf.outputs["BSDF"], output.inputs["Surface"])

    # Remove any previously attached surface texture nodes so repeated runs remain clean.
    for node in list(tree.nodes):
        if node.name.startswith("Surfaces_"):
            tree.nodes.remove(node)

    if base_color_img is not None:
        for link in list(bsdf.inputs["Base Color"].links):
            tree.links.remove(link)
        tex_color = tree.nodes.new("ShaderNodeTexImage")
        tex_color.name = "Surfaces_BaseColor"
        tex_color.image = base_color_img
        tex_color.extension = "REPEAT"
        tex_color.location = (-420, 240)
        tree.links.new(tex_color.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)

    if normal_img is not None:
        for link in list(bsdf.inputs["Normal"].links):
            tree.links.remove(link)
        tex_norm = tree.nodes.new("ShaderNodeTexImage")
        tex_norm.name = "Surfaces_NormalTex"
        tex_norm.image = normal_img
        tex_norm.extension = "REPEAT"
        tex_norm.location = (-560, -140)

        norm_map = tree.nodes.new("ShaderNodeNormalMap")
        norm_map.name = "Surfaces_NormalMap"
        norm_map.space = "TANGENT"
        norm_map.inputs["Strength"].default_value = normal_strength
        norm_map.location = (-240, -140)

        tree.links.new(tex_norm.outputs["Color"], norm_map.inputs["Color"])
        tree.links.new(norm_map.outputs["Normal"], bsdf.inputs["Normal"])

    if roughness_img is not None:
        tex_rough = tree.nodes.new("ShaderNodeTexImage")
        tex_rough.name = "Surfaces_Roughness"
        tex_rough.image = roughness_img
        tex_rough.extension = "EXTEND"
        tree.links.new(tex_rough.outputs["Color"], bsdf.inputs["Roughness"])


def build(seed: int = DEFAULT_SEED) -> Path:
    """Generate procedural stadium PNG textures, apply them, re-export stadium.glb, and update manifest."""
    _ensure_stadium_scene()

    specs_by_name = {spec.filename: spec for spec in TEXTURE_SPECS}
    texture_arrays = generate_texture_maps(seed=seed)

    TEXTURES_DIR.mkdir(parents=True, exist_ok=True)
    written_paths: dict[str, Path] = {}
    total_bytes = 0

    for idx, spec in enumerate(TEXTURE_SPECS):
        rgb = texture_arrays[spec.filename]
        height, width, _ = rgb.shape
        if width != spec.width or height != spec.height:
            raise RuntimeError(
                f"Generated shape mismatch for {spec.filename}: got {width}x{height}, expected {spec.width}x{spec.height}"
            )
        out_path = _save_rgb_png(
            rgb,
            TEXTURES_DIR / spec.filename,
            f"__gen_{idx}_{spec.filename}",
            spec.colorspace,
        )
        written_paths[spec.filename] = out_path
        total_bytes += out_path.stat().st_size

    if len(written_paths) < 6:
        raise RuntimeError(f"Expected at least 6 PNG textures, generated {len(written_paths)}")
    if total_bytes > MAX_TOTAL_TEXTURE_BYTES:
        raise RuntimeError(
            f"Combined PNG texture size {total_bytes} exceeds limit {MAX_TOTAL_TEXTURE_BYTES}"
        )

    _verify_determinism(seed, written_paths, specs_by_name)

    loaded_images: dict[str, bpy.types.Image] = {
        spec.filename: _load_png_image(
            written_paths[spec.filename],
            f"Img_{spec.asset_id}",
            spec.colorspace,
        )
        for spec in TEXTURE_SPECS
    }

    _apply_material_textures(
        "Stadium_Grass",
        base_color_img=loaded_images["stadium_grass_color.png"],
        normal_img=loaded_images["stadium_grass_normal.png"],
        normal_strength=0.65,
    )
    _apply_material_textures(
        "Stadium_OutfieldApron",
        base_color_img=loaded_images["stadium_apron_color.png"],
        normal_img=loaded_images["stadium_grass_normal.png"],
        normal_strength=0.55,
    )
    _apply_material_textures(
        "Stadium_Pitch",
        base_color_img=loaded_images["stadium_pitch_color.png"],
        normal_img=loaded_images["stadium_pitch_normal.png"],
        roughness_img=loaded_images["stadium_pitch_roughness.png"],
        normal_strength=0.72,
    )
    for node in bpy.data.materials["Stadium_Pitch"].node_tree.nodes:
        if node.type == "TEX_IMAGE" and node.name.startswith("Surfaces_"):
            node.extension = "EXTEND"
    _apply_material_textures(
        "Stadium_Concrete",
        base_color_img=loaded_images["stadium_concrete_color.png"],
        normal_img=loaded_images["stadium_concrete_normal.png"],
        normal_strength=0.65,
    )
    _apply_material_textures(
        "Stadium_BoundaryRope",
        base_color_img=loaded_images["stadium_boundary_color.png"],
    )

    output_path = PUBLIC_ASSETS_DIR / "stadium.glb"
    exported = export_scene_glb(output_path, export_animations=False)

    for spec in TEXTURE_SPECS:
        upsert_manifest_entry(
            spec.asset_id,
            written_paths[spec.filename],
            category="texture",
            author="CREASE project",
            license="Original project procedural work",
            source_url="tools/cricket/surfaces.py",
            format="PNG",
            modifications=spec.modifications,
            status="built by headless Blender harness, structurally verified",
            attribution="Original CREASE procedural cricket kit",
            extra={
                "seed": seed,
                "width": spec.width,
                "height": spec.height,
            },
        )

    upsert_manifest_entry(
        "stadium",
        exported,
        category="stadium",
        author="CREASE project",
        license="Original project procedural work",
        source_url="tools/cricket/stadium.py",
        format="GLB",
        modifications=(
            "Original procedural stadium with 20.12 m pitch, 70 m oval boundary, "
            "three-tier stands with steps and radial aisles, roof canopy, four floodlight towers, "
            "sight screen, scoreboard frame, perimeter ad boards, and seeded procedural grass, "
            "pitch, concrete, apron, and boundary textures"
        ),
        status="built by headless Blender harness, structurally verified",
        attribution="Original CREASE procedural cricket kit",
        originals=None,
    )
    return exported


if __name__ == "__main__":
    build()
