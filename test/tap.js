// El TAP debe conservar el espaciado real aunque el Wi‑Fi retrase los paquetes de forma irregular.
const { spawn } = require('child_process');
const path = require('path');
const WebSocket = require('ws');

const PORT = 7794;
const outs = [];
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'bridge', 'server.js'), '--mock', '--no-bonjour', '--port', String(PORT)], { stdio: ['pipe', 'pipe', 'inherit'] });
srv.stdout.on('data', (d) => {
  const t = performance.now();
  for (const l of String(d).split('\n')) if (/^MIDI> 0 b1 6a 7f/.test(l)) outs.push(t);
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const t28 = (t) => { t = Math.round(t) & 0x0fffffff; return [(t >> 21) & 0x7f, (t >> 14) & 0x7f, (t >> 7) & 0x7f, t & 0x7f]; };

(async () => {
  await wait(600);
  const ws = new WebSocket(`ws://localhost:${PORT}/ws`);
  await new Promise((r) => ws.on('open', r));
  // Pings para calibrar relojes (unos con retraso, como en Wi‑Fi)
  for (let i = 0; i < 8; i++) {
    const t = performance.now();
    setTimeout(() => ws.send(Buffer.from([0xff, i, ...t28(t)])), Math.random() * 60);
    await wait(100);
  }
  // 8 taps a 120 BPM (500 ms), cada uno llega con 0–80 ms de retraso aleatorio
  const t0 = performance.now() + 50;
  for (let k = 0; k < 8; k++) {
    const tTap = t0 + k * 500;
    await wait(Math.max(0, tTap - performance.now()));
    const jitter = Math.random() * 80;
    setTimeout(() => ws.send(Buffer.from([0xf9, 1, 106, ...t28(tTap)])), jitter);
  }
  await wait(700);
  ws.close();
  srv.kill();
  const iv = outs.slice(1).map((t, i) => t - outs[i]);
  const worst = Math.max(...iv.map((x) => Math.abs(x - 500)));
  const bpm = 60000 / (iv.reduce((a, b) => a + b, 0) / iv.length);
  const ok = outs.length === 8 && worst < 25;
  console.log(`  ${ok ? '✔' : '✘'} TAP con Wi‑Fi irregular (0–80 ms): ${outs.length} taps, BPM ${bpm.toFixed(1)}, error máx. ${worst.toFixed(1)} ms`);
  console.log(ok ? '\nTodo OK' : '\n1 fallo(s)');
  process.exit(ok ? 0 : 1);
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
