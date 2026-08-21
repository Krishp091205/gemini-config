/* ============================================================================
   PLATFORM MANAGER — Cross-platform backend router
   Detects Windows / WSL-Fedora / WSL-Ubuntu and routes UI actions accordingly.
   FedoraUIAgent is a sub-agent of UIUXMaster. Never a master.
   ============================================================================ */

'use strict';

const { execSync } = require('child_process');

function getBackend(platformInfo = {}) {
  if (platformInfo.hasFedora) return 'fedora-wsl';
  if (platformInfo.hasWSL)    return 'wsl';
  return 'windows';
}

// ── Windows desktop actions ────────────────────────────────────────────────────
const WindowsBackend = {
  setWallpaper(imagePath) {
    try {
      execSync(`powershell -Command "Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class Wallpaper { [DllImport(\\"user32.dll\\", CharSet = CharSet.Auto)] public static extern int SystemParametersInfo(int uAction, int uParam, string lpvParam, int fuWinIni); }'; [Wallpaper]::SystemParametersInfo(20, 0, '${imagePath}', 3)"`, { timeout: 5000 });
      return true;
    } catch (_) { return false; }
  },

  getCurrentTheme() {
    try {
      const out = execSync('reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize" /v AppsUseLightTheme 2>nul', {
        encoding: 'utf8', timeout: 2000
      });
      return out.includes('0x0') ? 'dark' : 'light';
    } catch (_) { return 'unknown'; }
  }
};

// ── Fedora UI Agent (via WSL) ──────────────────────────────────────────────────
// This is a sub-agent of UIUXMaster. Never promoted to master.
const FedoraUIAgent = {
  isAvailable(platformInfo) {
    return platformInfo?.hasFedora === true;
  },

  runGnomeCommand(cmd) {
    if (!this.isAvailable) return null;
    try {
      return execSync(`wsl -d Fedora -- bash -c "${cmd}" 2>/dev/null`, {
        encoding: 'utf8', timeout: 5000
      }).trim();
    } catch (_) { return null; }
  },

  getDesktopTheme() {
    return this.runGnomeCommand("gsettings get org.gnome.desktop.interface gtk-theme");
  },

  setDarkMode(on) {
    const val = on ? 'prefer-dark' : 'prefer-light';
    return this.runGnomeCommand(`gsettings set org.gnome.desktop.interface color-scheme ${val}`);
  }
};

module.exports = { getBackend, WindowsBackend, FedoraUIAgent };
