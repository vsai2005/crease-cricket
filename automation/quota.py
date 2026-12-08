"""Subscription allowance policy: real provider data only, a 10% reserve, and conservative handling of unknowns."""

import time

RESERVE_PERCENT = 10
# Antigravity runs only Gemini models here, so only the Gemini pool applies to its routing.
APPLICABLE_POOL = {"antigravity": "gemini"}
# A provider that reports no allowance is never treated as unlimited. It may take a few tasks per hour,
# and only after every provider with a verified allowance above the reserve has been considered.
UNKNOWN_ASSIGNMENTS_PER_HOUR = 4
UNKNOWN_WINDOW_SECONDS = 3600


def windows(record):
    """Return the applicable allowance windows from provider-reported quota rows."""
    rows = [row for row in (record.get("quota") or []) if isinstance(row.get("remaining"), (int, float))]
    needle = APPLICABLE_POOL.get(record.get("provider"))
    if needle:
        scoped = [row for row in rows if needle in str(row.get("pool", "")).lower()]
        # If the expected pool is absent, use every row: the lowest value is the conservative reading.
        rows = scoped or rows
    return rows


def assess(record, now=None, reserve=RESERVE_PERCENT):
    """Describe a provider's allowance. `known` is False when the provider reports no usable percentage."""
    now = now or time.time()
    rows = windows(record)
    cooldown = record.get("cooldown", 0) or 0
    active_cooldown = cooldown if cooldown > now else 0
    result = dict(provider=record.get("provider"), known=bool(rows), reserve=reserve, cooldown=active_cooldown or None,
                  windows=[dict(name=row.get("window"), pool=row.get("pool"), remaining=row["remaining"],
                                reset=row.get("reset")) for row in rows],
                  lowest=None, sufficient=False, reason="")
    if rows:
        lowest = min(rows, key=lambda row: row["remaining"])
        result["lowest"] = lowest["remaining"]
        if lowest["remaining"] <= reserve:
            # Reset times let the dashboard show when the provider can resume.
            result["resume_at"] = lowest.get("reset")
            result["reason"] = f"{lowest.get('window') or 'allowance'} at {lowest['remaining']}% (reserve {reserve}%)"
            return result
    if active_cooldown:
        result["resume_at"] = active_cooldown
        result["reason"] = "Provider cooldown from a recorded limit response"
        return result
    result["sufficient"] = True
    result["reason"] = "Allowance above reserve" if rows else "Unknown: no provider-reported allowance"
    return result


def label(assessment):
    """Dashboard text. Never invents a percentage."""
    if not assessment["known"]:
        return "Unknown"
    return f"{assessment['lowest']}%"


def unknown_budget_left(attempts, provider, now=None):
    """Count recent assignments to a provider with unknown allowance and report whether another is allowed."""
    now = now or time.time()
    recent = [row for row in attempts if row["provider"] == provider and now - row["started"] < UNKNOWN_WINDOW_SECONDS]
    return len(recent) < UNKNOWN_ASSIGNMENTS_PER_HOUR


def rank(records, order, recent_attempts, now=None, keep_order=False):
    """Order candidate providers: verified-sufficient first, then unknown within budget. Exhausted ones are dropped.

    keep_order keeps the caller's preference (used for recovery work). Cooldowns, the reserve and the unknown-allowance
    budget still remove providers."""
    now = now or time.time()
    known, unknown = [], []
    ordered = []
    for provider in order:
        record = records.get(provider, {})
        verdict = assess(record, now)
        if not verdict["sufficient"]:
            continue
        if not verdict["known"] and not unknown_budget_left(recent_attempts, provider, now):
            continue
        ordered.append(provider)
        (known if verdict["known"] else unknown).append(provider)
    return ordered if keep_order else known + unknown
