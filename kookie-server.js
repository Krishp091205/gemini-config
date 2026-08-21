/* KOOKIE local bridge — executes whitelisted laptop functions.
   Listens on 127.0.0.1:8765 only. Start: node kookie-server.js */
'use strict';
const http = require('http');
const { exec } = require('child_process');

const PS = c => `powershell -NoProfile -WindowStyle Hidden -Command "${c.replace(/"/g, '\\"')}"`;
const sh = cmd => new Promise(res => exec(cmd, { timeout: 15000 }, (e, so, se) =>
  res({ ok: !e, out: (so || '').trim(), err: e ? String(e.message || se).slice(0, 200) : '' })));

const APPS = {
  notepad: 'notepad', calculator: 'calc', calc: 'calc', chrome: 'chrome',
  edge: 'msedge', explorer: 'explorer', 'file explorer': 'explorer',
  paint: 'mspaint', cmd: 'cmd', 'command prompt': 'cmd',
  settings: 'start ms-settings:', 'task manager': 'taskmgr'
};

function sendKeys(ch, times) {
  return sh(PS(`$w=New-Object -ComObject WScript.Shell; 1..${times} | %%{ $w.SendKeys([char]${ch}); start-sleep -m 30 }`));
}

async function run(action, arg) {
  switch (action) {
    case 'ping': return { ok: true, msg: 'KOOKIE bridge online' };
    case 'open': {
      const a = APPS[arg];
      if (!a) return { ok: false, msg: `I don't know how to open ${arg}` };
      await sh(`start "" ${a}`);
      return { ok: true, msg: `Opening ${arg}` };
    }
    case 'volup':   await sendKeys(175, 12); return { ok: true, msg: 'Volume up' };
    case 'voldown': await sendKeys(174, 12); return { ok: true, msg: 'Volume down' };
    case 'mute':    await sendKeys(173, 1);  return { ok: true, msg: 'Toggled mute' };
    case 'playpause': await sendKeys(179, 1); return { ok: true, msg: 'Play/pause' };
    case 'screenshot': {
      const path = `${process.env.USERPROFILE}\\Pictures\\kookie-shot-${Date.now()}.png`;
      const r = await sh(PS(
        `Add-Type -AssemblyName System.Windows.Forms,System.Drawing;` +
        `$b=[System.Windows.Forms.SystemInformation]::VirtualScreen;` +
        `$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height;` +
        `$g=[System.Drawing.Graphics]::FromImage($bmp);` +
        `$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);` +
        `$bmp.Save('${path}'); Write-Output done`));
      return r.ok ? { ok: true, msg: 'Screenshot saved to Pictures' } : { ok: false, msg: 'Screenshot failed' };
    }
    case 'battery': {
      const r = await sh(PS(`(Get-CimInstance Win32_Battery | Select-Object -First 1).EstimatedChargeRemaining`));
      const pct = parseInt(r.out, 10);
      return isNaN(pct) ? { ok: false, msg: 'Battery info unavailable' }
                        : { ok: true, msg: `Battery is at ${pct} percent` };
    }
    case 'time': {
      const t = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
      return { ok: true, msg: `It's ${t}` };
    }
    case 'date': {
      const d = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      return { ok: true, msg: `Today is ${d}` };
    }
    case 'sysinfo': {
      const r = await sh(PS(
        `$c=[int](Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average;` +
        `$o=Get-CimInstance Win32_OperatingSystem;` +
        `$f=[math]::Round($o.FreePhysicalMemory/1MB,1);` +
        `$t=[math]::Round($o.TotalVisibleMemorySize/1MB,1);` +
        `Write-Output "$c|$f|$t"`));
      if (!r.out) return { ok: false, msg: 'System info unavailable' };
      const [c, f, t] = r.out.split('|');
      return { ok: true, msg: `CPU at ${c} percent. RAM free ${f} of ${t} gigabytes.` };
    }
    case 'search': {
      await sh(`start "" "https://www.google.com/search?q=${encodeURIComponent(arg)}"`);
      return { ok: true, msg: `Searching for ${arg}` };
    }
    case 'lock':
      await sh('rundll32.exe user32.dll,LockWorkStation');
      return { ok: true, msg: 'Locking laptop' };
    case 'sleep':
      await sh('rundll32.exe powrprof.dll,SetSuspendState 0,1,0');
      return { ok: true, msg: 'Going to sleep' };
    case 'shutdown':
      if (arg !== 'confirm') return { ok: false, confirm: true, msg: 'Say: Kookie, confirm shutdown.' };
      await sh('shutdown /s /t 5');
      return { ok: true, msg: 'Shutting down in five seconds' };
    default: return { ok: false, msg: 'Unknown action' };
  }
}

http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  let body = '';
  req.on('data', d => body += d);
  req.on('end', async () => {
    try {
      const { action, arg } = JSON.parse(body || '{}');
      const out = await run(action, arg);
      console.log(`[${new Date().toLocaleTimeString()}] ${action}${arg ? ':' + arg : ''} -> ${out.msg}`);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, msg: 'Bad request' }));
    }
  });
}).listen(8765, '127.0.0.1', () => console.log('KOOKIE bridge listening on http://127.0.0.1:8765'));
