"""Official CLI discovery, subscription checks, and fixed model selection."""

import json
import os
import re
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

FORBIDDEN = re.compile(r"astro|astra|fable|carbon", re.IGNORECASE)
UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\Z", re.IGNORECASE)
PREFERRED = {
    "codex": {"low": ("gpt-6-luna", "gpt-6.2-sol"),
              "medium": ("gpt-6.2-sol",), "high": ("gpt-6.2-sol",)},
    "claude": {"low": ("haiku", "sonnet"), "medium": ("sonnet",), "high": ("sonnet", "opus")},
    "antigravity": {"low": ("gemini-4-hydrogen-low",),
                    "medium": ("gemini-4-hydrogen-medium",),
                    "high": ("gemini-4-hydrogen-high", "gemini-4-neon-high")},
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


def probe_output(program, *args):
    try:
        proc = subprocess.run(cli_argv(program, *args), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                              stdin=subprocess.DEVNULL, encoding="utf-8", errors="replace",
                              env=environment(), timeout=20, check=False)
        return proc.returncode, proc.stdout
    except (OSError, subprocess.TimeoutExpired) as error:
        return 1, type(error).__name__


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
    version_code, version = probe_output(program, "--version")
    if version_code or not version.strip():
        return {**record, "status": "blocked", "detail": "CLI version probe failed"}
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
        code, output = probe_output(program, "models")
        models = []
        if not code:
            for line in output.splitlines():
                model, separator, display = line.partition("\t")
                if separator and model_allowed(provider, model, display):
                    models.append(model)
        usage_code, usage = probe_output(program, "usage")
        record["quota"] = (antigravity_usage(usage) or None) if usage_code == 0 else None
        signed_in = not code and bool(models) and record["quota"] is not None
        evidence = "Authenticated agy models and subscription quota"
    status = "ready" if signed_in and models else "blocked"
    detail = evidence if status == "ready" else (
        "Account available, but no allowlisted model is verified" if signed_in else
        "Supported subscription sign-in or CLI discovery could not be verified"
    )
    return {**record, "status": status, "models": models, "detail": detail}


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


def claude_permissions(paths):
    editable = [f'Edit(/{path}{"**" if path.endswith("/") else ""})' for path in paths]
    return json.dumps({"permissions": {
        "allow": editable,
        "blockReadsOutsideWorkingDirectories": True,
        "blockWritesOutsideWorkingDirectories": True,
        "denyInsteadOfPrompting": True,
    }})


def agy_permissions(worktree, paths):
    config = Path.home() / ".gemini" / "antigravity-cli" / "settings.json"
    old = decode_json(config.read_text(encoding="utf-8"), {}) if config.is_file() else {}
    existing = old.get("permissions", {}) if isinstance(old, dict) else {}
    denied = ["read_url(*)", "execute_url(*)", "mcp(*)"]
    return json.dumps({
        "agentMode": "", "toolPermission": "request-review", "allowNonWorkspaceAccess": False,
        "permissions": {
            "allow": [
                "command(regex:^git status --short( --untracked-files=all)?$)",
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
                   "--settings", claude_permissions(paths),
                   "--tools", "Read,Glob,Grep,Edit,Write", "--model", model, "--effort", effort]
        if session:
            command += ["--resume", session]
        return cli_argv(program, *command), prompt
    command = ["--sandbox", "--settings", agy_permissions(worktree, paths), "--print-timeout", f"{timeout}s",
               "--output-format", "stream-json", "--model", model, "--effort", effort,
               "--disable-slash-commands"]
    if session:
        command += ["--resume", session]
    return cli_argv(program, *command, "--print", prompt), None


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
