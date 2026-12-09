'use strict';

/**
 * electron/discordRpc.cjs — Gestor opcional y sin dependencias de Discord Rich Presence.
 * Si Discord no está instalado/abierto o el usuario desactiva la opción, no hace nada y jamás lanza error.
 */

const net = require('node:net');

const DISCORD_CLIENT_ID = process.env.AURA_DISCORD_CLIENT_ID || '1357902468135790246';

function getDiscordPipePath(index = 0) {
  if (process.platform === 'win32') {
    return `\\\\?\\pipe\\discord-ipc-${index}`;
  }
  const base =
    process.env.XDG_RUNTIME_DIR ||
    process.env.TMPDIR ||
    process.env.TMP ||
    process.env.TEMP ||
    '/tmp';
  return `${base}/discord-ipc-${index}`;
}

function encodeIpcFrame(opcode, payloadObj) {
  const data = Buffer.from(JSON.stringify(payloadObj), 'utf8');
  const header = Buffer.alloc(8);
  header.writeInt32LE(opcode, 0);
  header.writeInt32LE(data.length, 4);
  return Buffer.concat([header, data]);
}

function createDiscordRpcManager() {
  let enabled = false;
  let socket = null;
  let connected = false;
  let lastPresenceKey = '';

  function disconnect() {
    connected = false;
    lastPresenceKey = '';
    if (socket) {
      try {
        socket.destroy();
      } catch {
        /* ignorar */
      }
      socket = null;
    }
  }

  function connectIfNeeded() {
    if (!enabled || socket) return;
    try {
      const sock = net.createConnection(getDiscordPipePath(0));
      socket = sock;
      sock.on('connect', () => {
        try {
          sock.write(encodeIpcFrame(0, { v: 1, client_id: DISCORD_CLIENT_ID }));
          connected = true;
        } catch {
          disconnect();
        }
      });
      sock.on('error', () => disconnect());
      sock.on('close', () => disconnect());
    } catch {
      disconnect();
    }
  }

  function updatePresence(state) {
    if (!enabled) return;
    connectIfNeeded();
    if (!connected || !socket) return;

    const title = typeof state?.title === 'string' ? state.title.slice(0, 120) : '';
    const artist = typeof state?.artist === 'string' ? state.artist.slice(0, 120) : '';
    const isPlaying = Boolean(state?.isPlaying);
    const key = `${isPlaying}|${title}|${artist}`;
    if (key === lastPresenceKey) return;
    lastPresenceKey = key;

    const activity =
      isPlaying && title
        ? {
            details: title,
            state: artist ? `de ${artist}` : 'En Aura3D Studio',
            assets: {
              large_text: 'Aura3D Studio',
            },
          }
        : null;

    try {
      socket.write(
        encodeIpcFrame(1, {
          cmd: 'SET_ACTIVITY',
          args: { pid: process.pid, activity },
          nonce: String(Date.now()),
        })
      );
    } catch {
      disconnect();
    }
  }

  return {
    setEnabled(next) {
      enabled = Boolean(next);
      if (!enabled) disconnect();
      else connectIfNeeded();
    },
    updatePresence,
    destroy: disconnect,
  };
}

module.exports = { createDiscordRpcManager };
