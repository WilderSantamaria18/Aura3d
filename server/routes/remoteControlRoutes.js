import express from 'express';
import os from 'node:os';
import crypto from 'node:crypto';

export function detectLanIpv4() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, list] of Object.entries(ifaces)) {
    if (!Array.isArray(list)) continue;
    for (const addr of list) {
      if (!addr || addr.internal || addr.family !== 'IPv4') continue;
      const ip = addr.address;
      const lower = name.toLowerCase();
      // Deprioritize virtual adapters (WSL, Hyper-V, VirtualBox, Docker)
      const isVirtual = /vethernet|wsl|docker|virtual|vmware|vbox|tailscale|loopback/.test(lower);
      const isPrivate =
        ip.startsWith('192.168.') ||
        ip.startsWith('10.') ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
      candidates.push({ ip, score: (isPrivate ? 10 : 0) + (isVirtual ? -5 : 5) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.ip || '127.0.0.1';
}

export function generateRemotePin() {
  return String(crypto.randomInt(100000, 999999));
}

const REMOTE_HTML = `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
  <meta name="theme-color" content="#09090b" />
  <title>Auralis Remote</title>
  <style>
    *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
    body{margin:0;min-height:100vh;background:#09090b;color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;display:flex;align-items:center;justify-content:center;padding:20px}
    .card{width:100%;max-width:360px;background:rgba(24,24,27,.88);border:1px solid rgba(255,255,255,.1);border-radius:22px;padding:22px;box-shadow:0 24px 60px rgba(0,0,0,.6)}
    h1{margin:0 0 6px;font-size:18px;font-weight:700;letter-spacing:-.02em}
    .sub{margin:0 0 18px;font-size:12.5px;color:rgba(255,255,255,.55)}
    input[type=text]{width:100%;height:46px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#fff;font-size:20px;font-family:ui-monospace,monospace;letter-spacing:.25em;text-align:center;outline:none}
    .btn{width:100%;height:44px;margin-top:12px;border:none;border-radius:12px;background:#e4e4e7;color:#09090b;font-size:14px;font-weight:700;cursor:pointer}
    .err{margin-top:10px;font-size:12px;color:#fda4af;min-height:16px;text-align:center}
    .cover{width:100%;aspect-ratio:1/1;border-radius:16px;background:#18181b;overflow:hidden;margin-bottom:16px;display:flex;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,.08)}
    .cover img{width:100%;height:100%;object-fit:cover}
    .title{font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .artist{font-size:13px;color:rgba(255,255,255,.6);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .controls{display:flex;align-items:center;justify-content:center;gap:18px;margin:20px 0 14px}
    .cbtn{width:48px;height:48px;border-radius:999px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.07);color:#fff;font-size:18px;cursor:pointer;display:flex;align-items:center;justify-content:center}
    .cbtn.play{width:60px;height:60px;background:#e4e4e7;color:#09090b;font-size:22px;border:none}
    .row{display:flex;align-items:center;gap:10px;margin-top:10px}
    .row span{font-size:11px;color:rgba(255,255,255,.5);font-family:ui-monospace,monospace;min-width:34px}
    input[type=range]{flex:1;accent-color:#e4e4e7}
    .hidden{display:none}
    .pill{display:inline-block;padding:3px 9px;border-radius:999px;background:rgba(255,255,255,.08);font-size:11px;color:rgba(255,255,255,.65);margin-bottom:12px}
  </style>
</head>
<body>
  <div id="authCard" class="card">
    <div class="pill">Auralis LAN Remote</div>
    <h1>Conectar control remoto</h1>
    <p class="sub">Introduce el PIN de 6 dígitos que aparece en Auralis Studio.</p>
    <input id="pinInput" type="text" inputmode="numeric" maxlength="6" placeholder="000000" autocomplete="one-time-code" />
    <button id="connectBtn" class="btn">Conectar</button>
    <div id="authErr" class="err"></div>
  </div>

  <div id="ctrlCard" class="card hidden">
    <div class="pill" id="statusPill">Conectado</div>
    <div class="cover"><img id="coverImg" alt="" class="hidden" /><span id="coverFallback" style="opacity:.35;font-size:36px">♪</span></div>
    <div id="trackTitle" class="title">Sin reproducción</div>
    <div id="trackArtist" class="artist">Auralis Studio</div>
    <div class="row">
      <span id="posTxt">0:00</span>
      <input id="seekRange" type="range" min="0" max="100" value="0" />
      <span id="durTxt" style="text-align:right">0:00</span>
    </div>
    <div class="controls">
      <button id="prevBtn" class="cbtn" aria-label="Anterior">⏮</button>
      <button id="playBtn" class="cbtn play" aria-label="Reproducir o pausar">▶</button>
      <button id="nextBtn" class="cbtn" aria-label="Siguiente">⏭</button>
    </div>
    <div class="row">
      <span>Vol</span>
      <input id="volRange" type="range" min="0" max="100" value="80" />
      <span id="volTxt" style="text-align:right">80%</span>
    </div>
  </div>

  <script src="/socket.io/socket.io.js"></script>
  <script>
    const socket = io();
    const $ = (id) => document.getElementById(id);
    const fmt = (s) => { s = Math.max(0, Math.floor(Number(s)||0)); return Math.floor(s/60)+':'+String(s%60).padStart(2,'0'); };
    let currentDur = 0;

    const params = new URLSearchParams(location.search);
    if (params.get('pin')) $('pinInput').value = params.get('pin');

    function tryAuth() {
      const pin = ($('pinInput').value || '').trim();
      $('authErr').textContent = '';
      socket.emit('remote:auth', { pin });
    }
    $('connectBtn').onclick = tryAuth;
    $('pinInput').onkeydown = (e) => { if (e.key === 'Enter') tryAuth(); };

    socket.on('remote:auth-result', (res) => {
      if (res && res.ok) {
        $('authCard').classList.add('hidden');
        $('ctrlCard').classList.remove('hidden');
      } else {
        $('authErr').textContent = (res && res.error) || 'PIN incorrecto o control desactivado.';
      }
    });

    socket.on('remote:state', (st) => {
      if (!st) return;
      $('trackTitle').textContent = st.title || 'Sin reproducción';
      $('trackArtist').textContent = st.artist || 'Auralis Studio';
      $('playBtn').textContent = st.isPlaying ? '⏸' : '▶';
      currentDur = Number(st.duration) || 0;
      $('posTxt').textContent = fmt(st.currentTime);
      $('durTxt').textContent = fmt(currentDur);
      if (currentDur > 0) $('seekRange').value = String(Math.round((Number(st.currentTime||0) / currentDur) * 100));
      const vol = Math.round((Number(st.volume ?? 0.8)) * 100);
      $('volRange').value = String(vol);
      $('volTxt').textContent = vol + '%';
      if (st.coverUrl) {
        $('coverImg').src = st.coverUrl;
        $('coverImg').classList.remove('hidden');
        $('coverFallback').classList.add('hidden');
      } else {
        $('coverImg').classList.add('hidden');
        $('coverFallback').classList.remove('hidden');
      }
    });

    $('prevBtn').onclick = () => socket.emit('remote:command', { action: 'prev' });
    $('playBtn').onclick = () => socket.emit('remote:command', { action: 'toggle' });
    $('nextBtn').onclick = () => socket.emit('remote:command', { action: 'next' });
    $('seekRange').onchange = (e) => {
      if (currentDur > 0) socket.emit('remote:command', { action: 'seek', value: (Number(e.target.value)/100)*currentDur });
    };
    $('volRange').oninput = (e) => {
      const v = Number(e.target.value);
      $('volTxt').textContent = v + '%';
      socket.emit('remote:command', { action: 'volume', value: v / 100 });
    };
    if (params.get('pin')) setTimeout(tryAuth, 250);
  </script>
</body>
</html>`;

export function createRemoteControlController(io, port) {
  const state = {
    enabled: false,
    pin: generateRemotePin(),
    connectedSockets: new Set(),
    lastPlaybackState: {
      title: 'Sin reproducción',
      artist: 'Auralis Studio',
      coverUrl: '',
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      volume: 0.8,
    },
  };

  io.on('connection', (socket) => {
    socket.on('remote:auth', (payload) => {
      const pin = String(payload?.pin || '').trim();
      if (!state.enabled) {
        socket.emit('remote:auth-result', {
          ok: false,
          error: 'El control remoto LAN está desactivado en el escritorio.',
        });
        return;
      }
      if (pin !== state.pin) {
        socket.emit('remote:auth-result', { ok: false, error: 'PIN incorrecto.' });
        return;
      }
      socket.join('remote-clients');
      state.connectedSockets.add(socket.id);
      socket.emit('remote:auth-result', { ok: true });
      socket.emit('remote:state', state.lastPlaybackState);
      io.emit('remote:clients-changed', { count: state.connectedSockets.size });
    });

    socket.on('remote:command', (cmd) => {
      if (!state.enabled || !state.connectedSockets.has(socket.id)) return;
      if (!cmd || typeof cmd.action !== 'string') return;
      io.emit('remote:desktop-command', {
        action: cmd.action,
        value: cmd.value,
      });
    });

    socket.on('remote:desktop-state', (playback) => {
      if (!playback || typeof playback !== 'object') return;
      state.lastPlaybackState = { ...state.lastPlaybackState, ...playback };
      if (state.enabled) {
        io.to('remote-clients').emit('remote:state', state.lastPlaybackState);
      }
    });

    socket.on('disconnect', () => {
      if (state.connectedSockets.delete(socket.id)) {
        io.emit('remote:clients-changed', { count: state.connectedSockets.size });
      }
    });
  });

  const router = express.Router();

  router.get('/info', (_req, res) => {
    const lanIp = detectLanIpv4();
    const url = `http://${lanIp}:${port}/remote`;
    res.json({
      enabled: state.enabled,
      lanIp,
      port: Number(port),
      url,
      pin: state.pin,
      connectedClients: state.connectedSockets.size,
    });
  });

  router.post('/toggle', (req, res) => {
    state.enabled = Boolean(req.body?.enabled);
    if (!state.enabled) {
      state.connectedSockets.clear();
      io.emit('remote:clients-changed', { count: 0 });
    }
    const lanIp = detectLanIpv4();
    res.json({
      enabled: state.enabled,
      lanIp,
      port: Number(port),
      url: `http://${lanIp}:${port}/remote`,
      pin: state.pin,
      connectedClients: state.connectedSockets.size,
    });
  });

  router.post('/pin', (_req, res) => {
    state.pin = generateRemotePin();
    state.connectedSockets.clear();
    io.emit('remote:clients-changed', { count: 0 });
    res.json({ pin: state.pin, connectedClients: 0 });
  });

  const pageHandler = (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(REMOTE_HTML);
  };

  return { router, pageHandler };
}
