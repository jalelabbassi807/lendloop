#!/usr/bin/env python3
"""
Prove the bridge stays on this machine: list every socket held by the running
Premation app (Electron main + all its children: renderer, GPU, utility,
premation-engine) and by premation-mcp, from /proc.

  python3 -I bridge/net-audit.py        exit 0 = no TCP/UDP sockets at all

Passes when the only sockets are unix sockets (the MCP door, stdio pipes, X11,
D-Bus) — no TCP or UDP listener and no TCP/UDP connection to anywhere.
"""
import os
import re
import socket
import struct
import sys

ROOTS = re.compile(r"dist-electron/main\.js|premation-mcp|bridge/mcp/index\.js")


def cmdline(pid):
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f:
            return f.read().replace(b"\0", b" ").decode(errors="replace")
    except OSError:
        return ""


def ppid(pid):
    try:
        with open(f"/proc/{pid}/stat") as f:
            return int(f.read().rsplit(")", 1)[1].split()[1])
    except (OSError, IndexError, ValueError):
        return -1


pids = [int(p) for p in os.listdir("/proc") if p.isdigit()]
roots = {p for p in pids if ROOTS.search(cmdline(p)) and "net-audit" not in cmdline(p)}
tree = set(roots)
changed = True
while changed:
    changed = False
    for p in pids:
        if p not in tree and ppid(p) in tree:
            tree.add(p)
            changed = True

inodes = {}
for p in tree:
    try:
        for fd in os.listdir(f"/proc/{p}/fd"):
            try:
                link = os.readlink(f"/proc/{p}/fd/{fd}")
            except OSError:
                continue
            m = re.match(r"socket:\[(\d+)\]", link)
            if m:
                inodes.setdefault(m.group(1), set()).add(p)
    except OSError:
        pass


def addr(hexaddr, v6):
    ip, port = hexaddr.split(":")
    raw = bytes.fromhex(ip)
    if v6:
        raw = b"".join(struct.pack("<I", struct.unpack(">I", raw[i:i + 4])[0]) for i in range(0, 16, 4))
        return f"[{socket.inet_ntop(socket.AF_INET6, raw)}]:{int(port, 16)}"
    return f"{socket.inet_ntoa(struct.pack('<I', int(ip, 16)))}:{int(port, 16)}"


inet = []
for table in ("tcp", "tcp6", "udp", "udp6"):
    try:
        with open(f"/proc/net/{table}") as f:
            next(f)
            for line in f:
                cols = line.split()
                if cols[9] in inodes:
                    inet.append((table, addr(cols[1], table.endswith("6")), addr(cols[2], table.endswith("6")), cols[3], inodes[cols[9]]))
    except OSError:
        pass

unix = []
with open("/proc/net/unix") as f:
    next(f)
    for line in f:
        cols = line.split()
        if cols[6] in inodes and len(cols) > 7:
            unix.append(cols[7])

print(f"processes audited: {len(tree)} ({len(roots)} roots)")
for p in sorted(roots):
    print(f"  root {p}: {cmdline(p)[:110]}")
print(f"sockets held: {len(inodes)}  (unix: {len(inodes) - len(inet)}, tcp/udp: {len(inet)})")
for path in sorted(set(unix)):
    print(f"  unix  {path}")
for t, local, remote, state, owners in inet:
    print(f"  {t:5} local={local} remote={remote} state={state} pids={sorted(owners)}")
if not roots:
    print("FAIL: Premation is not running")
    sys.exit(2)
print("PASS: no TCP/UDP sockets" if not inet else "FAIL: TCP/UDP sockets found")
sys.exit(0 if not inet else 1)
