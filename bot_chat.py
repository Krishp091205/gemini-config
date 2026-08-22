"""KOOKIE/KENPACHI terminal chat client.

Talks to the voice-engine chat brain, executes agent/bridge actions,
and speaks replies through each persona's own voice.
Stdlib only - runs inside the voice venv.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.request

BASE = "http://127.0.0.1:8766"
BRIDGE = "http://127.0.0.1:8765"

CYAN, MAG, GRN, RED, DIM, RST = "\033[96m", "\033[95m", "\033[92m", "\033[91m", "\033[90m", "\033[0m"

BANNER = r"""
   ____ ___  __  __ __  __  ___  _   _
  / ___/ _ \|  \/  |  \/  |/ _ \| \ | |
 | |  | (_) | |\/| | |\/| | | | |  \| |
 | |___\__, |_|  | | |  | | |_| | |\  |
  \____| /_/|_|  |_|_|  |_|\___/|_| \_|
      K O O K I E   ·   K E N P A C H I
"""


def post(url: str, payload: dict, timeout: int = 120):
    req = urllib.request.Request(
        url, data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode())


def wait_engine():
    sys.stdout.write(DIM + "linking voice core " + RST)
    for _ in range(40):
        try:
            with urllib.request.urlopen(BASE + "/health", timeout=3):
                print(GRN + "LINKED" + RST)
                return True
        except Exception:
            print(".", end="", flush=True)
            time.sleep(2)
    print(RED + "OFFLINE" + RST)
    return False


def speak(text: str, persona: str) -> None:
    try:
        post(BASE + "/voice/play", {"text": text, "persona": persona}, timeout=300)
    except Exception:
        print(DIM + "(voice playback failed)" + RST)


def main() -> int:
    if sys.platform == "win32":
        import os
        os.system("")
    persona = "kookie"
    muted = False

    print(CYAN + BANNER + RST)
    if not wait_engine():
        print(RED + "Voice engine unreachable. Start it, then rerun 'bot'." + RST)
        return 1

    print(DIM + "commands: /mode kookie|kenpachi · /mute · /who · /exit" + RST)
    print(GRN + f"[{persona.upper()}] online. Say something." + RST)

    while True:
        try:
            line = input(f"{MAG}{'ken@chi' if persona == 'kenpachi' else 'kookie'}{RST} you> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            break
        if not line:
            continue
        low = line.lower()

        if low in ("/exit", "/quit", "exit", "quit"):
            break
        if low == "/help":
            print(DIM + "/mode kookie|kenpachi · /mute · /who · /exit" + RST)
            continue
        if low.startswith("/mode"):
            want = low.split()[-1] if len(low.split()) > 1 else ""
            if want in ("kookie", "kenpachi"):
                persona = want
                print(GRN + f"switched to {persona.upper()}" + RST)
                if not muted:
                    if persona == "kenpachi":
                        try:
                            post(BASE + "/voice/activate", {}, timeout=300)
                        except Exception:
                            speak("Hehehe... Finally... my turn.", persona)
                    else:
                        speak("Hi there! Kookie's back. What can I help you with?", persona)
            else:
                print(RED + "usage: /mode kookie|kenpachi" + RST)
            continue
        if low == "/mute":
            muted = not muted
            print(DIM + ("muted" if muted else "voice on") + RST)
            continue
        if low == "/who":
            print(DIM + "chatting as " + persona.upper() + RST)
            continue

        try:
            brain = post(BASE + "/voice/chat", {"text": line, "persona": persona})
        except Exception:
            print(RED + "[engine lost] " + RST + DIM + "retrying next line" + RST)
            continue

        if brain.get("type") == "agent":
            agent = brain.get("agent", "")
            print(CYAN + f"→ summoning {agent}" + RST)
            try:
                res = post(BASE + "/voice/agents/run",
                           {"agent": agent, "arg": brain.get("arg", line)})
                reply = res.get("message") or f"{agent}: no response."
            except Exception:
                reply = "Agent ring offline."
        elif brain.get("type") == "action":
            print(CYAN + "→ executing on laptop" + RST)
            try:
                out = post(BRIDGE + "/", {"action": "intent", "arg": brain.get("arg", line)},
                           timeout=180)
                reply = out.get("msg") or ("Done." if out.get("ok") else "That failed.")
            except Exception:
                reply = "Bridge offline."
        else:
            reply = brain.get("reply", "...")

        who = "KENPACHI" if persona == "kenpachi" else "KOOKIE"
        color = MAG if persona == "kenpachi" else CYAN
        print(f"{color}[{who}]{RST} {reply}")
        if not muted:
            speak(reply, persona)

    print(DIM + "core sleeping. bye." + RST)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except BrokenPipeError:
        sys.exit(0)
