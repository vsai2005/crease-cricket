const key = document.querySelector('meta[name="cricket-control-key"]').content;
const byId = (id) => document.getElementById(id);
const dialog = byId("details");
const previous = new Map();
const gateNames = ["Foundation", "Playable over", "Live motion play", "Polish", "Expansion"];
const providerNames = { codex: "Codex", claude: "Claude Code", antigravity: "Antigravity" };

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(text, data) {
  const node = element("button", text);
  node.type = "button";
  Object.assign(node.dataset, data);
  return node;
}

function row(title, state, notes, controls = []) {
  const item = element("div");
  const content = element("div");
  const heading = element("div", undefined, "row-title");
  const badge = element("span", state.replaceAll("-", " "), "tag");
  badge.dataset.state = state;
  heading.append(element("strong", title), badge);
  content.append(heading, ...notes.filter(Boolean).map((note) => element("p", note, "secondary")));
  item.append(content);
  if (controls.length) {
    const actions = element("div", undefined, "actions");
    actions.append(...controls);
    item.append(actions);
  }
  return item;
}

function renderIfChanged(id, data, draw) {
  const signature = JSON.stringify(data);
  if (signature === previous.get(id)) return;
  previous.set(id, signature);
  byId(id).replaceChildren(...draw(data));
}

function humanDate(timestamp) {
  return new Date(timestamp * 1000).toLocaleString();
}

function size(value) {
  if (value == null) return "Unknown";
  if (value >= 1024 ** 3) return `${(value / 1024 ** 3).toFixed(2)} GiB`;
  if (value >= 1024 ** 2) return `${(value / 1024 ** 2).toFixed(2)} MiB`;
  return `${(value / 1024).toFixed(1)} KiB`;
}

function drawSupervision(view) {
  const supervisor = view.supervisor;
  const heartbeat = (stamp) => (stamp ? humanDate(stamp) : "none yet");
  const rows = [row("Recovery supervisor", supervisor ? "ready" : "unchecked", [
    supervisor ? `Status: ${supervisor.status}` : "Starts with the control room",
    `Current recovery task: ${supervisor?.current ?? "none"}`,
    `Network: ${view.network}`,
    `Controller heartbeat: ${heartbeat(view.controller_heartbeat)} · Watchdog heartbeat: ${heartbeat(view.watchdog_heartbeat)}`,
    `Last successful development task: ${supervisor?.last_success ? supervisor.last_success.task : "none yet"}`,
  ])];
  for (const [name, info] of Object.entries(view.allowance)) {
    const windows = info.windows.map((item) =>
      `${item.pool} · ${item.name}: ${item.remaining}%` + (item.reset ? ` · resets ${humanDate(item.reset)}` : ""));
    rows.push(row(`${providerNames[name]} allowance: ${info.label}`,
      info.sufficient ? "ready" : "quota-limited", [
        ...(windows.length ? windows : ["Unknown: this provider reports no allowance. Routing stays conservative."]),
        `Reserve ${view.reserve}% · ${info.reason}`,
        info.cooldown && `Cooldown until ${humanDate(info.cooldown)}`,
        info.resume_at && `Resumes after ${humanDate(info.resume_at)}`,
      ]));
  }
  for (const item of view.recoveries) {
    rows.push(row(`Recovery: ${item.task}`, item.state, [
      `Cause: ${item.kind} (${item.category})`, `Attempts: ${item.attempts} of 3`, item.detail,
      item.evidence && `Evidence: ${item.evidence}`,
    ]));
  }
  const history = view.switches.map((item) =>
    `${humanDate(item.time)} · ${item.task}: ${providerNames[item.source]} → ${providerNames[item.target]}` +
    (item.reason ? ` (${item.reason})` : ""));
  rows.push(row("Agent switching history", "info", history.length ? history : ["No switches recorded."]));
  const restarts = view.restarts.map((item) => `${humanDate(item.time)} · ${item.reason}`);
  rows.push(row("Controller restart history", "info", restarts.length ? restarts : ["No restarts recorded."]));
  const blockers = [
    ...(supervisor?.blockers ?? []).map((item) => `${item.task}: ${item.kind} · ${item.detail}`),
    ...view.policy_blockers.map((item) => `${item.operation}: ${item.reason}`),
  ];
  rows.push(row("Unresolved blockers", blockers.length ? "blocked" : "ready",
    blockers.length ? blockers : ["No unresolved blockers."]));
  return rows;
}

function render(data) {
  byId("mode").textContent = data.mode;
  byId("game-status").textContent = data.game.status;
  byId("open-game").hidden = !data.game.running;
  const startGame = document.querySelector('button[data-action="game"]');
  startGame.disabled = !data.game.available || data.game.latest;
  startGame.textContent = data.game.running ? "Serve latest build" : "Start verified build";
  const queued = data.tasks.filter((task) => ["queued", "retry", "blocked", "running"].includes(task.state));
  byId("queue-count").textContent = `${queued.length} active · ${data.tasks.length} registered`;
  for (const [action, mode] of Object.entries({ pause: "paused", resume: "running", stop: "stopped" })) {
    document.querySelector(`button[data-action="${action}"]`).disabled = data.mode === mode;
  }
  renderIfChanged("task-list", data.tasks, (tasks) => tasks.map((task) => row(
    task.id, task.state, [
      task.spec.objective,
      `Priority ${task.priority} · ${task.attempts}/${task.spec.max_attempts} attempts` +
      (task.spec.dependencies.length ? ` · depends on ${task.spec.dependencies.join(", ")}` : "") +
      (task.spec.requires_gates?.length ? ` · requires Gate ${task.spec.requires_gates.join(", ")}` : ""),
      task.detail,
    ], [
      button("Prompt", { detail: `/api/prompt?task=${encodeURIComponent(task.id)}` }),
      ...(task.state === "registered" ? [button("Queue", { action: "enqueue", task: task.id })] : []),
      ...(task.state === "review" ? [button("Integrate", { action: "integrate", task: task.id })] : []),
      ...(["queued", "running", "retry", "blocked"].includes(task.state) ?
        [button("Stop task", { action: "stop-task", task: task.id })] : []),
      ...(["held", "retry", "blocked"].includes(task.state) ?
        [button("Restart task", { action: "restart-task", task: task.id })] : []),
    ],
  )));
  renderIfChanged("gate-list", data.gates, (gates) => gates.map((gate) => row(
    `${gate.id} · ${gateNames[Number(gate.id)]}`, gate.state, [gate.detail], [
      ...(["0", "1"].includes(gate.id) ? [button("Verify", { action: "verify", gate: gate.id })] : []),
      ...(gate.log ? [button("Log", { detail: `/api/gate-log?gate=${gate.id}` })] : []),
    ],
  )));
  const cooling = Object.values(data.providers).filter((info) => info.cooldown > Date.now() / 1000).map((info) => info.provider);
  renderIfChanged("provider-list", [data.providers, cooling], ([providers]) => Object.entries(providerNames).map(([id, name]) => {
    const info = providers[id];
    if (!info) return row(name, "unchecked", ["Run Check access to inspect the official CLI."]);
    const quota = info.quota?.length ? info.quota.map((item) =>
      `${item.pool} · ${item.window}: ${item.remaining}%` + (item.reset ? ` · resets ${humanDate(item.reset)}` : ""),
    ) : ["Quota remaining unknown"];
    return row(name, info.cooldown > Date.now() / 1000 ? "quota-limited" : info.status, [
      info.version, info.detail, info.models.join(", "), ...quota,
      info.cooldown > Date.now() / 1000 && `Cooldown until ${humanDate(info.cooldown)}`,
      `Checked ${humanDate(info.checked)}`,
    ]);
  }));
  renderIfChanged("supervision-list", data.supervision, drawSupervision);
  byId("reserve").textContent = `Reserve ${data.supervision.reserve}% · agents at or below it get no new tasks`;
  renderIfChanged("attempt-list", data.attempts, (attempts) => attempts.length ? attempts.map((attempt) => row(
    `${attempt.task} #${attempt.number}`, attempt.status,
    [`${providerNames[attempt.provider]} · ${attempt.model} · ${attempt.effort}`, attempt.detail, humanDate(attempt.started)],
    [button("Log", { detail: `/api/log?attempt=${attempt.id}` })],
  )) : [element("p", "No attempts recorded.", "secondary")]);
  renderIfChanged("hardware", data.hardware, (hardware) => {
    if (!hardware) return [element("dt", "Hardware"), element("dd", "Sampling")];
    const stats = {
      CPU: `${hardware.cpu} · ${hardware.logical_cores ?? "Unknown"} logical cores`,
      Memory: `${size(hardware.memory_bytes?.available)} available / ${size(hardware.memory_bytes?.total)} total`,
      GPU: hardware.gpu.adapter ?? "Unknown",
      "GPU load": hardware.gpu.utilization_percent == null ? "Unknown" : `${hardware.gpu.utilization_percent}%`,
      "GPU memory": hardware.gpu.memory_mib
        ? `${hardware.gpu.memory_mib.used} / ${hardware.gpu.memory_mib.total} MiB` : "Unknown",
      "GPU workloads": hardware.gpu_workloads,
      "Worker limit": hardware.worker_limit,
    };
    return Object.entries(stats).flatMap(([label, value]) => [element("dt", label), element("dd", value)]);
  });
  renderIfChanged("asset-list", data.assets, (assets) =>
    assets.length ? assets.map((asset) =>
      element("li", [asset.name, size(asset.size), asset.status, asset.license].filter(Boolean).join(" · "))) :
      [element("li", "No manifest or runtime assets found.")]);
  renderIfChanged("event-list", data.events, (events) =>
    events.length ? events.map((event) => element("li", `${humanDate(event.time)} · ${event.message}`)) :
      [element("li", "No activity recorded.")]);
}

async function request(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
}

async function refresh() {
  try {
    render(await request("/api/status"));
  } catch (error) {
    byId("feedback").textContent = error.message;
  }
}

document.addEventListener("click", async (event) => {
  const trigger = event.target.closest("button[data-action],button[data-detail]");
  if (!trigger) return;
  const { action, task, gate, detail } = trigger.dataset;
  trigger.disabled = true;
  try {
    if (detail) {
      const value = await request(detail);
      byId("detail-title").textContent = detail.includes("/prompt") ? "Generated prompt" : "Recorded log";
      byId("detail-text").textContent = value.text;
      if (!dialog.open) dialog.showModal();
    } else {
      await request("/api/action", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Control-Key": key },
        body: JSON.stringify({ action, task, gate }),
      });
      byId("feedback").textContent = action === "probe" || action === "verify" ? "Check started." : "Action accepted.";
    }
  } catch (error) {
    byId("feedback").textContent = error.message;
  } finally {
    trigger.disabled = false;
    if (action) await refresh();
  }
});

byId("close-details").addEventListener("click", () => dialog.close());
refresh();
setInterval(refresh, 3500);
