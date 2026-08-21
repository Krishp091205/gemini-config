// WebSocket Telemetry Connection
const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const wsUrl = `${wsProtocol}//${window.location.host}/ws/telemetry`;
let ws;

function initWebSocket() {
  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log("WebSocket connected to MasterAgent telemetry stream.");
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === 'TELEMETRY_UPDATE') {
        updateTelemetryGauges(data.metrics);
        updateAgentsRoster(data.agents);
        updateLogStream(data.logs);
        updateAuditStream(data.audit);
      }
    } catch (err) {
      console.error("Error parsing WS telemetry:", err);
    }
  };

  ws.onclose = () => {
    console.warn("WebSocket closed. Retrying connection in 3 seconds...");
    setTimeout(initWebSocket, 3000);
  };
}

// 1. Update Telemetry Gauges
function updateTelemetryGauges(metrics) {
  if (!metrics) return;
  const cpu = metrics.cpu_percent || 0;
  const ram = metrics.memory_percent || 0;
  const disk = metrics.disk_percent || 0;
  const procs = metrics.process_count || 0;

  document.getElementById('val-cpu').innerText = `${cpu.toFixed(1)}%`;
  document.getElementById('bar-cpu').style.width = `${Math.min(cpu, 100)}%`;

  document.getElementById('val-ram').innerText = `${ram.toFixed(1)}%`;
  document.getElementById('bar-ram').style.width = `${Math.min(ram, 100)}%`;

  document.getElementById('val-disk').innerText = `${disk.toFixed(1)}%`;
  document.getElementById('bar-disk').style.width = `${Math.min(disk, 100)}%`;

  document.getElementById('val-procs').innerText = procs;
}

// 2. Update Sub-Agents Roster
function updateAgentsRoster(agents) {
  const container = document.getElementById('agents-roster');
  if (!container || !agents) return;

  container.innerHTML = '';
  Object.values(agents).forEach(agent => {
    const card = document.createElement('div');
    card.className = 'agent-card';
    card.innerHTML = `
      <div class="agent-info">
        <h4>${agent.agent_name}</h4>
        <p>Executed Tasks: ${agent.tasks_executed}</p>
      </div>
      <div class="agent-status-tag">${agent.status}</div>
    `;
    container.appendChild(card);
  });
}

// 3. Dispatch Natural Goal
async function dispatchGoal() {
  const input = document.getElementById('cmd-input');
  const resultDiv = document.getElementById('cmd-result');
  const goal = input.value.trim();

  if (!goal) return;
  resultDiv.innerText = "Dispatching goal to MasterAgent...";

  try {
    const res = await fetch('/api/task/dispatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: goal })
    });
    const data = await res.json();
    resultDiv.innerText = `Result: ${JSON.stringify(data.result || data.error || data, null, 2)}`;
    input.value = '';
    refreshProcesses();
  } catch (err) {
    resultDiv.innerText = `Error: ${err.message}`;
  }
}

// Allow Enter key to submit goal
document.getElementById('cmd-input')?.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') dispatchGoal();
});

// 4. Windows Process Manager
async function refreshProcesses() {
  const tbody = document.getElementById('process-table-body');
  if (!tbody) return;

  try {
    const res = await fetch('/api/processes?limit=30');
    const data = await res.json();
    tbody.innerHTML = '';

    data.processes.forEach(proc => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${proc.pid}</td>
        <td><strong>${proc.name}</strong></td>
        <td>${proc.username}</td>
        <td>${proc.cpu_percent}%</td>
        <td>${proc.memory_mb} MB</td>
        <td>
          <button class="btn-danger" onclick="killProcess(${proc.pid}, '${proc.name}')">Kill</button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (err) {
    console.error("Error refreshing processes:", err);
  }
}

async function killProcess(pid, name) {
  if (!confirm(`Are you sure you want to terminate process '${name}' (PID ${pid})?`)) return;

  try {
    const res = await fetch('/api/process/kill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pid: pid, force: true })
    });
    const data = await res.json();
    alert(JSON.stringify(data.result || data.error || data));
    refreshProcesses();
  } catch (err) {
    alert(`Failed to kill process: ${err.message}`);
  }
}

// 5. Update Logs & Audit Streams
function updateLogStream(logs) {
  const container = document.getElementById('log-stream');
  if (!container || !logs) return;

  container.innerHTML = logs.map(l => 
    `<div class="log-entry ${l.level}">[${l.timestamp.split('T')[1].slice(0, 8)}] [${l.agent_name}] [${l.level}] - ${l.message}</div>`
  ).join('');
}

function updateAuditStream(audit) {
  const container = document.getElementById('audit-stream');
  if (!container || !audit) return;

  container.innerHTML = audit.map(a => 
    `<div class="log-entry ${a.status === 'BLOCKED' ? 'ERROR' : 'INFO'}">[${a.timestamp.split('T')[1].slice(0, 8)}] [AUDIT:${a.action}] [${a.status}] - Target: ${a.target}</div>`
  ).join('');
}

// Initial loads
window.addEventListener('DOMContentLoaded', () => {
  initWebSocket();
  refreshProcesses();
});
