// Prueba del modo MainStage: setlist + Program Change, pedal, reloj MIDI, sincronía entre dispositivos y bloqueo.
const { spawn } = require('child_process');
const path = require('path');
const os = require('os');
const fs = require('fs');
let chromium;
try { ({ chromium } = require('playwright')); } catch (_) { console.log('Playwright no disponible; omito la prueba.'); process.exit(0); }

const PORT = 7793;
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nano-home-'));
const sent = [];
const srv = spawn(process.execPath, [path.join(__dirname, '..', 'bridge', 'server.js'), '--mock', '--no-bonjour', '--port', String(PORT)], {
  stdio: ['pipe', 'pipe', 'inherit'],
  env: { ...process.env, HOME: home },
});
srv.stdout.on('data', (d) => { for (const l of String(d).split('\n')) if (l.startsWith('MIDI>')) sent.push(l.slice(6)); });
const inject = (l) => srv.stdin.write(l + '\n');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, msg) => { console.log((ok ? '  ✔ ' : '  ✘ ') + msg); if (!ok) fails++; };
const has = (re) => sent.some((s) => re.test(s));

(async () => {
  await wait(700);
  const browser = await chromium.launch();
  const ctxA = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const ctxB = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
  const a = await ctxA.newPage();
  const b = await ctxB.newPage();
  const errors = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(e.message));
  for (const p of [a, b]) {
    await p.goto(`http://localhost:${PORT}/?modo=mainstage`);
    await p.waitForFunction(() => document.querySelector('#status').classList.contains('on'));
  }
  check(await a.isVisible('#page-live'), 'abre en la pestaña «En vivo»');
  check(!(await a.isVisible('#tabs button[data-page="mixer"]')), 'pestañas de Logic ocultas');

  // Crear setlist con el editor
  await a.click('#btn-edit-setlist');
  for (const [name, key, bpm, notes] of [['Intro', 'Do', '90', 'Pad + piano'], ['Tema 2', 'Sol', '120', 'Coro x2\nSolo de sintetizador'], ['Final', 'Re', '128', '']]) {
    await a.click('#se-add');
    const row = a.locator('.se-row').last();
    await row.locator('.se-name').fill(name);
    await row.locator('.se-key').fill(key);
    await row.locator('.se-bpm').fill(bpm);
    if (notes) await row.locator('.se-notes').fill(notes);
  }
  await a.click('#se-save');
  await wait(400);
  check(fs.existsSync(path.join(home, '.nano-control', 'setlist.json')), 'setlist guardada en el Mac');
  check((await a.locator('#setlist li').count()) === 3, 'setlist con 3 temas en el iPad');
  check((await b.locator('#setlist li').count()) === 3, 'el iPhone recibió la setlist automáticamente');

  sent.length = 0;
  await a.click('#setlist li:nth-child(2)');
  await wait(250);
  check(has(/^0 c0 01$/), 'tocar «Tema 2» envía Program Change 1');
  check((await a.textContent('#now-name')) === 'Tema 2', 'tema actual en grande');
  check((await a.textContent('#now-notes')).includes('Coro x2'), 'notas del tema visibles');
  check((await b.textContent('#live-now-name')).includes('Tema 2'), 'el otro dispositivo sigue el cambio de tema');

  sent.length = 0;
  await a.keyboard.press('ArrowRight');
  await wait(200);
  check(has(/^0 c0 02$/), 'pedal (flecha →) pasa al siguiente: PC 2');

  // Reloj MIDI a 120 BPM (20.83 ms por tick)
  inject('0 fa');
  for (let i = 0; i < 72; i++) { inject('0 f8'); await wait(20.83); }
  await wait(200);
  const bpm = parseFloat(await a.textContent('#bpm'));
  check(Math.abs(bpm - 120) < 6, 'tempo del reloj MIDI ≈ 120 BPM (leído: ' + bpm + ')');

  // Tap tempo envía CC106
  sent.length = 0;
  await a.click('.live-actions .tap');
  await wait(150);
  check(has(/^0 b0 6a 7f/), 'TAP envía CC106');

  await a.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'ms-ipad-live.png') });
  await b.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'ms-iphone-live.png') });

  // Bloqueo de escenario
  await a.click('#btn-lock');
  sent.length = 0;
  await a.click('#btn-next', { force: true });
  await a.click('#setlist li:nth-child(1)', { force: true });
  await wait(200);
  check(!has(/^0 c0/), 'bloqueado: no cambia de tema por un toque accidental');
  check(await a.evaluate(() => document.body.classList.contains('locked')), 'modo bloqueo activo');

  // Desbloquear (mantener 1 s) y pegar la lista con secciones
  const lb = await a.locator('#btn-lock').boundingBox();
  await a.mouse.move(lb.x + lb.width / 2, lb.y + lb.height / 2);
  await a.mouse.down();
  await wait(1200);
  await a.mouse.up();
  check(!(await a.evaluate(() => document.body.classList.contains('locked'))), 'mantener 1 s desbloquea');
  await a.click('#btn-edit-setlist');
  await a.click('#se-bulk-wrap summary');
  await a.fill('#se-bulk', 'Set 1\nB - SAVES bASS\nAb - FOR EVERYONE\nSolar Noise\nSet 2\nC - Closer');
  await a.click('#se-bulk-apply');
  await a.click('#se-save');
  await wait(400);
  check((await a.locator('#setlist li.section').count()) === 2, 'secciones Set 1 / Set 2 en la setlist');
  check((await a.locator('#setlist li:not(.section)').count()) === 4, '4 patches importados pegando la lista');
  sent.length = 0;
  await a.click('#setlist li:has-text("C - Closer")');
  await wait(200);
  check(has(/^0 c0 03$/), 'PC numerados saltando las secciones (C - Closer = PC 3)');
  check((await a.textContent('#now-key')).includes('C'), 'tono leído del nombre');
  await a.keyboard.press('ArrowLeft');
  await wait(150);
  check((await a.textContent('#now-name')) === 'Solar Noise', 'anterior salta la sección');

  // Controles con la plantilla «TWO»
  await a.click('#tabs button[data-page="controls"]');
  check((await a.locator('.ctl-strip').count()) === 10, 'plantilla TWO: 10 tiras');
  sent.length = 0;
  const fb = await a.locator('.ctl-strip').first().locator('.fader').boundingBox();
  await a.mouse.move(fb.x + fb.width / 2, fb.y + fb.height - 20);
  await a.mouse.down();
  await a.mouse.move(fb.x + fb.width / 2, fb.y + 20, { steps: 6 });
  await a.mouse.up();
  await wait(150);
  check(has(/^0 b0 02 /), 'fader 1 envía CC2 (Breath), como en tu concierto');
  // Editar un control
  await a.click('#ctl-bar .ctl-edit');
  await a.locator('.ctl-strip').first().locator('.knob2').click();
  await a.fill('#ctl-editor input[name=n]', 'Filtro');
  await a.fill('#ctl-editor input[name=cc]', '74');
  await a.click('#ctl-editor button[value=ok]');
  await wait(150);
  check((await a.locator('.ctl-strip').first().locator('.cc').first().textContent()).includes('CC74'), 'control editado: Filtro CC74');
  await a.click('#ctl-bar .ctl-edit'); // salir de edición
  // Plantilla nanoKONTROL2: fader 1 = CC0, knob 1 = CC16, R1 = CC64
  await a.selectOption('#ctl-bar select', 'nk2');
  await wait(200);
  check((await a.locator('[data-ctl="0:c"]').count()) === 1, 'nanoKONTROL2: botones S/M/R');
  sent.length = 0;
  const nb = await a.locator('.ctl-strip').first().locator('.fader').boundingBox();
  await a.mouse.move(nb.x + nb.width / 2, nb.y + nb.height - 20);
  await a.mouse.down();
  await a.mouse.move(nb.x + nb.width / 2, nb.y + 30, { steps: 5 });
  await a.mouse.up();
  await a.locator('.ctl-strip').first().locator('button:has-text("R")').click();
  await wait(200);
  check(has(/^0 b0 00 /) && has(/^0 b0 40 7f/), 'nanoKONTROL2: fader 1 = CC0, botón R1 = CC64');
  await a.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'ms-ipad-nk2.png') });
  await a.selectOption('#ctl-bar select', 'two');
  await wait(200);
  await a.locator('.ctl-strip').first().locator('.cc').first().waitFor();
  // volver a poner el knob editado para las comprobaciones siguientes
  await a.click('#ctl-bar .ctl-edit');
  await a.locator('.ctl-strip').first().locator('.knob2').click();
  await a.fill('#ctl-editor input[name=n]', 'Filtro');
  await a.fill('#ctl-editor input[name=cc]', '74');
  await a.click('#ctl-editor button[value=ok]');
  await wait(150);
  await a.click('#ctl-bar .ctl-edit');
  // Asistente de conexión
  await a.click('.wiz-open');
  check((await a.textContent('.wz-name')).includes('CC74'), 'asistente: paso 1 = Filtro CC74');
  sent.length = 0;
  await a.click('.wz-send');
  await wait(600);
  const moves = sent.filter((l) => /^0 b0 4a /.test(l)).length;
  check(moves >= 5, 'asistente: «Mover» envía un movimiento (' + moves + ' mensajes CC74)');
  await a.click('.wz-next');
  check((await a.textContent('.wz-name')).includes('CC15'), 'asistente: paso 2 = Tweak 2 CC15');
  check(await a.isVisible('.wiz-target'), 'asistente: resalta el control en pantalla');
  await a.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'ms-ipad-wizard.png') });
  await a.click('.wz-close');
  await a.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'ms-ipad-controls.png') });
  await b.click('#tabs button[data-page="controls"]');
  await b.setViewportSize({ width: 390, height: 844 });
  await wait(200);
  await b.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'ms-phone-controls.png') });
  await b.click('#tabs button[data-page="live"]');
  await wait(200);
  await b.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'ms-phone-live.png') });

  // Plantilla «Worship Keys»: canal 2, módulos con su XY
  await a.selectOption('#ctl-bar select', 'wk');
  await wait(200);
  check((await a.locator('.ctl-strip').count()) === 8, 'Worship Keys: 8 canales como en la plantilla');
  check((await a.locator('.ctl-views button').count()) === 5, 'Worship Keys: vistas Mezcla / Live Arps / Latch Pads / Drum Loops');
  sent.length = 0;
  const wf = await a.locator('.ctl-strip').first().locator('.fader').boundingBox();
  await a.mouse.move(wf.x + wf.width / 2, wf.y + wf.height - 20);
  await a.mouse.down();
  await a.mouse.move(wf.x + wf.width / 2, wf.y + 40, { steps: 5 });
  await a.mouse.up();
  await wait(150);
  check(has(/^0 b1 46 /), 'Reverse Ambience envía CC70 por el canal 2');
  await a.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'wk-mix.png') });
  await a.click('.ctl-views button:has-text("Pads de notas")');
  await wait(150);
  sent.length = 0;
  await a.click('.ctl-panel:not([hidden]) .key:has-text("F#")');
  const lxy = await a.locator('.ctl-panel:not([hidden]) .xy').boundingBox();
  await a.mouse.click(lxy.x + lxy.width * 0.8, lxy.y + lxy.height * 0.2);
  await wait(200);
  check(has(/^0 b1 56 7f/), 'Latch Pads: botón F# = CC86 canal 2');
  check(has(/^0 b1 1e /) && has(/^0 b1 1f /), 'Latch Pads: XY envía Shimmer CC30 y Filter CC31');
  // On/Off: cada toque es una pulsación completa (127 y 0), también al apagar
  sent.length = 0;
  await a.click('.ctl-panel:not([hidden]) .cp-head button');
  await wait(100);
  await a.click('.ctl-panel:not([hidden]) .cp-head button');
  await wait(150);
  const onMsgs = sent.filter((l) => /^0 b1 2e 7f/.test(l)).length;
  const offMsgs = sent.filter((l) => /^0 b1 2e 00/.test(l)).length;
  check(onMsgs === 2 && offMsgs === 2, `On/Off: 2 toques = 2 pulsaciones completas (127×${onMsgs}, 0×${offMsgs})`);
  await a.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'wk-latch.png') });
  await a.click('.ctl-views button:has-text("Arpegios")');
  await a.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'wk-arps.png') });
  // Asistente recorre también los módulos y cambia de vista solo
  await a.click('.wiz-open');
  const total = parseInt((await a.textContent('.wz-step')).match(/de (\d+)/)[1], 10);
  check(total >= 60, 'asistente Worship Keys: ' + total + ' pasos (mezcla + módulos + acciones)');
  for (let k = 0; k < 37; k++) await a.click('.wz-next');
  check(await a.locator('.ctl-panel[data-view="arps"]').isVisible(), 'asistente cambia solo a la vista Live Arps');
  sent.length = 0;
  await a.click('.wz-send');
  await wait(500);
  check(sent.some((l) => /^0 b1 /.test(l)), 'asistente envía por el canal 2 de la plantilla');
  await a.click('.wz-close');
  await b.click('#tabs button[data-page="controls"]');
  await b.selectOption('#ctl-bar select', 'wk');
  await b.click('.ctl-views button[data-view="drums"]');
  await wait(200);
  await b.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'wk-phone-drums.png') });

  // Teléfono en horizontal (pantalla baja): los faders deben tener recorrido y el rack va a su vista
  await b.setViewportSize({ width: 780, height: 350 });
  await b.click('.ctl-views button[data-view="mix"]');
  await wait(250);
  const fh = (await b.locator('.ctl-strip').first().locator('.fader').boundingBox()).height;
  check(fh >= 90, 'móvil horizontal: el fader tiene recorrido (' + Math.round(fh) + ' px)');
  check(await b.isVisible('.rack-view-btn'), 'móvil horizontal: botón «Rack» visible');
  await b.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'wk-phone-land-mix.png') });
  await b.click('.rack-view-btn');
  await wait(150);
  sent.length = 0;
  const rk = await b.locator('.rack-panel .knob2').first().boundingBox();
  await b.mouse.move(rk.x + rk.width / 2, rk.y + rk.height / 2);
  await b.mouse.down();
  await b.mouse.move(rk.x + rk.width / 2, rk.y - 40, { steps: 4 });
  await b.mouse.up();
  await wait(150);
  check(has(/^0 b1 14 /), 'vista Rack: Keys Verb envía CC20 canal 2');
  await b.screenshot({ path: path.join(process.env.SHOTS || '/tmp', 'wk-phone-land-rack.png') });
  // TAP fijo arriba, en cualquier pestaña
  sent.length = 0;
  await b.click('.tap-top');
  await wait(150);
  await wait(150);
  check(has(/^0 b0 6a 7f/), 'TAP fijo en la barra superior envía CC106');

  await a.click('#btn-settings', { force: true });
  check(errors.length === 0, 'sin errores JS ' + errors.join(' | '));
  await browser.close();
  srv.kill();
  fs.rmSync(home, { recursive: true, force: true });
  console.log(fails ? `\n${fails} fallo(s)` : '\nTodo OK');
  process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); srv.kill(); process.exit(1); });
