"""Official CLI discovery, subscription checks, and fixed model selection."""

import json
import os
import re
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

from . import policy

FORBIDDEN = re.compile(r"astro|astra|fable|carbon", re.IGNORECASE)
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\Z", re.IGNORECASE)
PREFERRED = {
    "codex": {"low": ("gpt-6-luna", "gpt-6.2-sol"),
              "medium": ("gpt-6.2-sol",), "high": ("gpt-6.2-sol",)},
    "claude": {"low": ("haiku", "sonnet"), "medium": ("sonnet",), "high": ("sonnet", "opus")},
    "antigravity": {effort: ("gemini-pro-orchestrator-neon", "gemini-4-neon-medium", "gemini-4-hydrogen-medium")
                    for effort in ("low", "medium", "high")},
}
AUTH_ENV = {
    "OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_ORG_ID", "OPENAI_PROJECT_ID",
    "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL",
    "ANTHROPIC_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL", "ANTHROPIC_CUSTOM_MODEL_OPTION",
    "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
    "CLAUDE_CODE_USE_CLAUDE_AI", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT",
    "GOOGLE_API_KEY", "GEMINI_API_KEY", "GOOGLE_APPLICATION_CREDENTIALS",
    "CODEX_API_KEY", "CODEX_MANAGED_BY_NPM", "CODEX_THREAD_ID",
}


def environment():
    return {key: value for key, value in os.environ.items() if key.upper() not in AUTH_ENV}


def executable(name):
    if os.name == "nt":
        return shutil.which(name + ".exe") or shutil.which(name + ".cmd")
    return shutil.which(name)


def cli_argv(program, *args):
    if os.name == "nt" and program.lower().endswith((".cmd", ".bat")):
        # Resolve the official npm shim without passing untrusted text through cmd.exe.
        shim = Path(program)
        if shim.stem == "claude":
            package = shim.parent / "node_modules" / "@anthropic-ai" / "claude-code"
            native = package / "bin" / "claude.exe"
            if native.is_file():
                return [str(native), *args]
            entry = package / "cli.js"
        elif shim.stem == "codex":
            entry = shim.parent / "node_modules" / "@openai" / "codex" / "bin" / "codex.js"
        else:
            entry = shim.parent / "node_modules" / "npm" / "bin" / "npm-cli.js"
        node = executable("node")
        if not node or not entry.is_file():
            raise OSError(f"Missing Node entry point for {shim.name}")
        return [node, str(entry), *args]
    return [program, *args]


def probe_output(program, *args, timeout=20, attempts=1):
    """Run a read-only CLI probe. Retry only timeouts: a slow CLI on a loaded laptop is not a broken CLI."""
    outcome = (1, "")
    for _ in range(max(1, attempts)):
        try:
            proc = subprocess.run(cli_argv(program, *args), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  stdin=subprocess.DEVNULL, encoding="utf-8", errors="replace",
                                  env=environment(), timeout=timeout, check=False)
            return proc.returncode, proc.stdout
        except subprocess.TimeoutExpired as error:
            outcome = (1, type(error).__name__)
        except OSError as error:
            return 1, type(error).__name__
    return outcome


LIMIT_RESET = re.compile(r"try again at (\w+) (\d{1,2})(?:st|nd|rd|th)?, (\d{4}) (\d{1,2}):(\d{2}) ([AP]M)", re.I)


def parse_limit_reset(text):
    """Return the local epoch time from a 'try again at Dec 3rd, 2026 1:42 AM' usage-limit message."""
    match = LIMIT_RESET.search(text or "")
    if not match:
        return None
    month, day, year, hour, minute, meridiem = match.groups()
    try:
        moment = datetime.strptime(f"{month[:3]} {day} {year} {hour}:{minute} {meridiem.upper()}", "%b %d %Y %I:%M %p")
    except ValueError:
        return None
    return moment.timestamp()


def codex_limit_reset(now=None, home=None, scan=40):
    """Find a future Codex usage-limit reset recorded by any local Codex session (CLI, app or worker)."""
    now = now or datetime.now().timestamp()
    root = Path(home or os.environ.get("CODEX_HOME", str(Path.home() / ".codex"))) / "sessions"
    try:
        files = sorted(root.rglob("rollout-*.jsonl"), key=lambda path: path.stat().st_mtime, reverse=True)[:scan]
    except OSError:
        return None
    latest = None
    for path in files:
        try:
            if now - path.stat().st_mtime > 8 * 86400:
                break
            with path.open(encoding="utf-8", errors="replace") as stream:
                for line in stream:
                    if "usage_limit_exceeded" not in line:
                        continue
                    reset = parse_limit_reset(line.replace("\u2019", "'"))
                    if reset and reset > now and (latest is None or reset > latest):
                        latest = reset
        except OSError:
            continue
    return latest


def decode_json(output, fallback):
    try:
        return json.loads(output)
    except (ValueError, TypeError):
        return fallback


def model_allowed(provider, model, display=""):
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,79}", model) or FORBIDDEN.search(f"{model} {display}"):
        return False
    if provider == "claude":
        return bool(re.fullmatch(r"claude-(?:sonnet|haiku|opus)-[0-9][0-9.-]*", model))
    return any(model in choices for choices in PREFERRED.get(provider, {}).values())


def codex_models():
    home = Path(os.environ.get("CODEX_HOME", str(Path.home() / ".codex")))
    try:
        data = decode_json((home / "models_cache.json").read_text(encoding="utf-8"), {})
    except OSError:
        return []
    return [row["slug"] for row in data.get("models", [])
            if row.get("visibility") == "list" and model_allowed("codex", row.get("slug", ""), row.get("display_name", ""))]


def claude_models(runs):
    path = runs / "claude-models.json"
    try:
        records = decode_json(path.read_text(encoding="utf-8"), [])
    except OSError:
        return []
    return [row["model"] for row in records
            if isinstance(row, dict) and row.get("account_picker_evidence", "").strip()
            and model_allowed("claude", row.get("model", ""), row.get("display", ""))]


def antigravity_usage(output):
    quotas = []
    for line in output.splitlines():
        columns = line.split("\t")
        if len(columns) != 4 or not columns[2].endswith("%"):
            continue
        try:
            remaining = int(columns[2].rstrip("%"))
            reset = datetime.fromisoformat(columns[3].replace("Z", "+00:00")).timestamp()
        except ValueError:
            continue
        if 0 <= remaining <= 100:
            quotas.append(dict(pool=columns[0], window=columns[1], remaining=remaining, reset=reset if reset > 0 else None))
    return quotas


def discover(provider, runs):
    program = executable("agy" if provider == "antigravity" else provider)
    record = dict(provider=provider, executable=program, version=None, status="missing", models=[], quota=None,
                  detail="Official CLI is absent")
    if not program:
        return record
    version_code, version = probe_output(program, "--version", timeout=60, attempts=2)
    if version_code or not version.strip():
        reason = version.strip().splitlines()[-1][:60] if version.strip() else "no output"
        return {**record, "status": "blocked", "detail": f"CLI version probe failed ({reason})"}
    record["version"] = version.strip().splitlines()[-1][:96]
    if provider == "codex":
        code, output = probe_output(program, "login", "status")
        signed_in = not code and "Logged in using ChatGPT" in output
        models = codex_models() if signed_in else []
        evidence = "ChatGPT sign-in and local Codex CLI model catalog"
    elif provider == "claude":
        code, output = probe_output(program, "auth", "status", "--json")
        auth = decode_json(output, {})
        signed_in = not code and auth.get("loggedIn") is True and auth.get("authMethod") == "claude.ai"
        signed_in = signed_in and auth.get("subscriptionType") in {"pro", "max", "team", "enterprise"}
        models = claude_models(runs) if signed_in else []
        evidence = "Subscription sign-in and recorded account model-picker evidence"
    else:
        code, output = probe_output(program, "models", timeout=90, attempts=2)
        models = []
        if not code:
            for line in output.splitlines():
                model, separator, display = line.partition("\t")
                if separator and model_allowed(provider, model, display):
                    models.append(model)
        usage_code, usage = probe_output(program, "usage", timeout=90, attempts=2)
        record["quota"] = (antigravity_usage(usage) or None) if usage_code == 0 else None
        signed_in = not code and bool(models) and record["quota"] is not None
        evidence = "Authenticated agy models and subscription quota"
    status = "ready" if signed_in and models else "blocked"
    detail = evidence if status == "ready" else (
        "Account available, but no allowlisted model is verified" if signed_in else
        "Supported subscription sign-in or CLI discovery could not be verified"
    )
    return {**record, "status": status, "models": models, "detail": detail}


def effective_effort(provider, effort):
    """Antigravity always runs at medium: Orchestrator Neon has one tier, and the fallbacks are the Medium models."""
    return "medium" if provider == "antigravity" else effort


def select_model(record, effort):
    if record.get("status") != "ready":
        return None
    provider = record["provider"]
    for choice in PREFERRED[provider][effort]:
        for model in record["models"]:
            if model_allowed(provider, model) and (model == choice or
               (provider == "claude" and model.startswith(f"claude-{choice}-"))):
                return model
    return None


def codex_permissions(paths):
    scope = ['"."="read"', *(f'{json.dumps(path.rstrip("/"))}="write"' for path in paths)]
    filesystem = '{":minimal"="read",":workspace_roots"={' + ",".join(scope) + "}}"
    return ["-c", 'default_permissions="cricket-worker"', "-c",
            "permissions.cricket-worker={filesystem=" + filesystem + ",network={enabled=false}}"]


def claude_rule_path(worktree, path):
    """Claude Code matches `//abs/path` against absolute paths; Windows drives become `//c/...`."""
    absolute = (Path(worktree).resolve() / path.rstrip("/")).as_posix()
    if len(absolute) > 2 and absolute[1] == ":":
        absolute = "/" + absolute[0].lower() + absolute[2:]
    return "/" + absolute + ("/**" if path.endswith("/") else "")


def claude_permissions(worktree, paths, commands=()):
    editable = [f"Edit({claude_rule_path(worktree, path)})" for path in paths]
    return json.dumps({"permissions": {
        "allow": editable + policy.claude_rules(commands),
        "blockReadsOutsideWorkingDirectories": True,
        "blockWritesOutsideWorkingDirectories": True,
        "denyInsteadOfPrompting": True,
    }})


def agy_permissions(worktree, paths, commands=()):
    config = Path.home() / ".gemini" / "antigravity-cli" / "settings.json"
    old = decode_json(config.read_text(encoding="utf-8"), {}) if config.is_file() else {}
    existing = old.get("permissions", {}) if isinstance(old, dict) else {}
    denied = ["read_url(*)", "execute_url(*)", "mcp(*)", "invoke_subagent(*)", "define_subagent(*)",
              "manage_subagents(*)", "browser_subagent(*)"]
    return json.dumps({
        "agentMode": "", "toolPermission": "request-review", "allowNonWorkspaceAccess": False,
        "permissions": {
            "allow": [
                *policy.agy_rules(commands),
                *(f"write_file({(worktree / path).as_posix()})" for path in paths),
            ],
            "ask": existing.get("ask", []),
            "deny": [*existing.get("deny", []), *denied],
        },
    })


def invocation(record, model, effort, session, prompt, timeout, worktree, paths):
    provider = record["provider"]
    if model not in record["models"] or not model_allowed(provider, model):
        raise ValueError("Model is outside the verified allowlist")
    program = record["executable"]
    commands = policy.worker_commands()
    if provider == "codex":
        flags = ["--ignore-user-config", "--disable", "hooks", "--disable", "multi_agent",
                 "--disable", "multi_agent_v2", "--json", "--model", model,
                 "-c", f'model_reasoning_effort="{effort}"', *codex_permissions(paths)]
        if os.name == "nt":
            flags += ["--enable", "prefer_mxc"]
        # Resume options are narrower than fresh exec options. Keep sandbox and approval policy global.
        command = ["-a", "never", "exec"]
        command += ["resume", *flags, session, "-"] if session else [*flags, "-"]
        return cli_argv(program, *command), prompt
    if provider == "claude":
        command = ["--print", "--verbose", "--output-format", "stream-json", "--safe-mode",
                   "--restricted", "--strict-mcp-config", "--permission-mode", "dontAsk",
                   "--settings", claude_permissions(worktree, paths, commands),
                   "--tools", "Read,Glob,Grep,Edit,Write" + (",Bash" if commands else ""), "--model", model,
                   "--effort", effort]
        if session:
            command += ["--resume", session]
        return cli_argv(program, *command), prompt
    command = ["--sandbox", "--settings", agy_permissions(worktree, paths, commands), "--print-timeout", f"{timeout}s",
               "--output-format", "stream-json", "--model", model,
               "--disable-slash-commands"]
    if "orchestrator" not in model:
        command += ["--effort", effort]
    if session:
        command += ["--resume", session]
    return cli_argv(program, *command, "--print", prompt), None


def permission_denied(output, pattern):
    """Detect worker permission denials from structured events, not from file text the worker merely read."""
    for line in output.splitlines():
        if not line.startswith("{"):
            if pattern.search(line):
                return True
            continue
        row = decode_json(line, None)
        if not isinstance(row, dict):
            continue
        result = row.get("result")
        if row.get("permission_denials") or (isinstance(result, dict) and result.get("denied_actions")):
            return True
        step = row.get("step_update")
        if isinstance(step, dict) and step.get("state") == "ERROR" and                 pattern.search(str(step.get("tool_info", {}).get("error", {}).get("message", ""))):
            return True
        message = row.get("message")
        if row.get("type") == "user" and isinstance(message, dict) and isinstance(message.get("content"), list):
            for block in message["content"]:
                text = block.get("content") if isinstance(block, dict) and block.get("type") == "tool_result" else None
                if isinstance(text, str) and text.startswith("Permission to use ") and " denied" in text[:120]:
                    return True
    return False


def session_from_log(provider, logfile):
    with logfile.open(encoding="utf-8", errors="replace") as stream:
        for line in stream:
            if not line.startswith("{"):
                continue
            row = decode_json(line, {})
            if not isinstance(row, dict):
                continue
            identity = row.get("thread_id") if provider == "codex" and row.get("type") == "thread.started" else (
                row.get("session_id") or row.get("conversation_id") if provider != "codex" else None
            )
            if provider == "antigravity" and row.get("event") in {"step_update", "result"}:
                event = row.get(row["event"], {})
                if isinstance(event, dict):
                    identity = event.get("conversation_id") or identity
            if isinstance(identity, str) and UUID.fullmatch(identity):
                return identity
    return None
