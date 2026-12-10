(function () {
  'use strict';

  /* =========================================================================
     EDICIONES KANTERO — ANIMATED SPLASH SCREEN (1,5 s EXACTOS)
     Adaptado a la estética y texturas de FLUXCORE 3D
     ========================================================================= */
  const USER_CFG = window.CANTERO_SPLASH_CONFIG || {};

  const CONFIG = {
    LOGO_SRC: USER_CFG.LOGO_SRC || '44767.png',
    THEME: USER_CFG.THEME || 'fluxcore', // 'fluxcore' | 'auto' | 'oscuro' | 'papel'
    BRAND_TOP: USER_CFG.BRAND_TOP || 'Ediciones',
    BRAND_BOTTOM: USER_CFG.BRAND_BOTTOM || 'Kantero',
    LOGO_SCALE: typeof USER_CFG.LOGO_SCALE === 'number' ? USER_CFG.LOGO_SCALE : 0.5,
    MIN_MARGIN: typeof USER_CFG.MIN_MARGIN === 'number' ? USER_CFG.MIN_MARGIN : 0.08,
    TOTAL_DURATION: typeof USER_CFG.TOTAL_DURATION === 'number' ? USER_CFG.TOTAL_DURATION : 1500,
    REDUCED_MOTION_DURATION: 600,
    MAX_DPR: 2,
    SOUND_ENABLED: typeof USER_CFG.SOUND_ENABLED === 'boolean' ? USER_CFG.SOUND_ENABLED : true,
    SOUND_VOLUME: typeof USER_CFG.SOUND_VOLUME === 'number' ? USER_CFG.SOUND_VOLUME : 0.85,
    TIMINGS: {
      ENTER_END: 80,        // 0-80: entrada del lápiz desde esquina inferior derecha
      BG_END: 650,          // 80-650: fondo (escalera + engranaje) en diagonal ↘ -> ↖
      TEXT_MID: 875,        // 650-875: "Ediciones" de derecha a izquierda
      TEXT_END: 1100,       // 875-1100: "Kantero" de derecha a izquierda
      MOVE_DOT_END: 1180,   // 1100-1180: desplazamiento al punto final
      IMPACT: 1180,         // 1180: punto fuerte, rotura de punta, carboncillo y sacudida
      PENCIL_EXIT_END: 1238,// 1180-1238: retirada inmediata del lápiz (sin restos del lápiz)
      SHAKE_DUR: 150,       // ~150 ms de sacudida breve
      PAUSE_END: 1350,      // 1180-1350: pausa con logo completo
      FADE_END: 1500        // 1350-1500: fundido de salida
    }
  };

  // Inyectar estilos y DOM del overlay automáticamente si no existen
  if (!document.getElementById('cantero-splash-style')) {
    const st = document.createElement('style');
    st.id = 'cantero-splash-style';
    st.textContent =
      '#cantero-splash{position:fixed;inset:0;z-index:2147483647;overflow:hidden;touch-action:none;' +
      'user-select:none;-webkit-user-select:none;pointer-events:auto;opacity:1;will-change:opacity;' +
      'background:radial-gradient(circle at 50% 44%,#112659 0%,#061026 54%,#020611 100%);}' +
      '#cantero-splash.is-hidden{display:none!important;pointer-events:none!important;}' +
      '#cantero-splash-canvas{display:block;width:100%;height:100%;}';
    document.head.appendChild(st);
  }

  let overlay = document.getElementById('cantero-splash');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'cantero-splash';
    overlay.setAttribute('aria-hidden', 'true');
    overlay.setAttribute('role', 'presentation');
    overlay.innerHTML = '<canvas id="cantero-splash-canvas"></canvas>';
    if (document.body.firstChild) document.body.insertBefore(overlay, document.body.firstChild);
    else document.body.appendChild(overlay);
  }

  const canvas = document.getElementById('cantero-splash-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  // Offscreen canvases del tamaño del logotipo (60 fps fluidos en Android gama media)
  const maskCanvas = document.createElement('canvas');
  const maskCtx = maskCanvas.getContext('2d');
  const compCanvas = document.createElement('canvas');
  const compCtx = compCanvas.getContext('2d');

  let logoSource = null;        // Image (44767.png) o Canvas procedural de respaldo
  let logoIsOriginalImg = false;
  let logoNaturalW = 760;
  let logoNaturalH = 540;

  let rafId = null;
  let reducedTimer = null;
  let vw = 0, vh = 0, dpr = 1;
  let drawX = 0, drawY = 0, drawW = 0, drawH = 0;
  let audioCtx = null;
  let noiseBuffer = null;
  let activeAudioNodes = [];
  let bgStars = [];

  /* =========================================================================
     UTILIDADES DE COMPATIBILIDAD Y TEMA VISUAL
     ========================================================================= */
  function easeOutCubic(p) { return 1 - Math.pow(1 - p, 3); }
  function easeInQuad(p) { return p * p; }
  function easeInOutQuad(p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  function roundedRectPath(c, x, y, w, h, r) {
    if (typeof c.roundRect === 'function') {
      c.beginPath();
      c.roundRect(x, y, w, h, r);
      return;
    }
    const rad = Math.min(Array.isArray(r) ? r[1] : r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + w - rad, y);
    c.quadraticCurveTo(x + w, y, x + w, y + rad);
    c.lineTo(x + w, y + h - rad);
    c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    c.lineTo(x, y + h);
    c.closePath();
  }

  function isLightTheme() {
    if (CONFIG.THEME === 'papel') return true;
    return false;
  }

  function initBgStars() {
    bgStars = [];
    for (let i = 0; i < 36; i++) {
      bgStars.push({
        rx: (Math.sin(i * 78.233) * 0.5 + 0.5),
        ry: (Math.cos(i * 45.164) * 0.5 + 0.5),
        r: 1.0 + (i % 3) * 0.8,
        a: 0.14 + (i % 5) * 0.07,
        cyan: i % 3 !== 0
      });
    }
  }
  initBgStars();

  // Fondo adaptado a FluxCore 3D (degradado abisal + sutil retícula geométrica + destello central)
  function drawThemedBackground() {
    if (isLightTheme()) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, vw, vh);
      return;
    }

    const cx = vw * 0.5;
    const cy = vh * 0.45;
    const maxR = Math.hypot(vw, vh) * 0.72;
    const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, maxR);
    grad.addColorStop(0, '#132c66');
    grad.addColorStop(0.50, '#07122c');
    grad.addColorStop(1, '#020611');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, vw, vh);

    // Textura sutil de rejilla tecnológica FluxCore
    const step = 36;
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = (vw % step) * 0.5; x < vw; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, vh);
    }
    for (let y = (vh % step) * 0.5; y < vh; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(vw, y);
    }
    ctx.stroke();

    // Halo energético dorado-cian muy sutil tras el logo
    const halo = ctx.createRadialGradient(cx, vh * 0.5, 12, cx, vh * 0.5, Math.min(vw, vh) * 0.42);
    halo.addColorStop(0, 'rgba(0, 229, 255, 0.12)');
    halo.addColorStop(0.55, 'rgba(251, 191, 36, 0.05)');
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, vw, vh);

    // Motas energéticas flotantes de FluxCore
    for (let i = 0; i < bgStars.length; i++) {
      const s = bgStars[i];
      ctx.fillStyle = s.cyan
        ? 'rgba(125, 211, 252, ' + s.a + ')'
        : 'rgba(253, 224, 71, ' + (s.a * 0.85) + ')';
      ctx.beginPath();
      ctx.arc(s.rx * vw, s.ry * vh, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  /* =========================================================================
     LOGOTIPO PROCEDURAL DE RESPALDO (SOLO SI 44767.png NO ESTÁ EN EL REPO)
     Si subes tu 44767.png a la raíz del repo, se usará tu PNG original tal cual.
     ========================================================================= */
  function buildFallbackSketchLogo() {
    const W = 760, H = 540;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');

    const ink = isLightTheme() ? '#0f172a' : '#f8fafc';
    const subInk = isLightTheme() ? '#334155' : '#bae6fd';
    const accent = '#fbbf24';

    g.save();
    g.lineCap = 'round';
    g.lineJoin = 'round';

    // 1. Engranaje bocetado a lápiz (centro-arriba)
    const gx = 395, gy = 178, rOut = 104, rIn = 78;
    g.strokeStyle = subInk;
    g.lineWidth = 4.5;
    g.beginPath();
    const teeth = 12;
    for (let i = 0; i < teeth; i++) {
      const a0 = (i / teeth) * Math.PI * 2;
      const a1 = ((i + 0.35) / teeth) * Math.PI * 2;
      const a2 = ((i + 0.50) / teeth) * Math.PI * 2;
      const a3 = ((i + 0.85) / teeth) * Math.PI * 2;
      if (i === 0) g.moveTo(gx + Math.cos(a0) * rIn, gy + Math.sin(a0) * rIn);
      g.lineTo(gx + Math.cos(a1) * rIn, gy + Math.sin(a1) * rIn);
      g.lineTo(gx + Math.cos(a1 + 0.04) * rOut, gy + Math.sin(a1 + 0.04) * rOut);
      g.lineTo(gx + Math.cos(a2) * rOut, gy + Math.sin(a2) * rOut);
      g.lineTo(gx + Math.cos(a2 + 0.04) * rIn, gy + Math.sin(a2 + 0.04) * rIn);
      g.lineTo(gx + Math.cos(a3) * rIn, gy + Math.sin(a3) * rIn);
    }
    g.closePath();
    g.stroke();

    // Segundo trazo fino tipo grafito sobre el engranaje
    g.globalAlpha = 0.55;
    g.lineWidth = 2;
    g.beginPath();
    g.arc(gx, gy, 54, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.arc(gx, gy, 34, 0, Math.PI * 2);
    g.stroke();

    // Sombreado diagonal a lápiz dentro del aro
    for (let k = -80; k <= 80; k += 14) {
      g.beginPath();
      g.moveTo(gx + k - 22, gy - 68);
      g.lineTo(gx + k + 22, gy + 68);
      g.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      g.stroke();
    }
    g.globalAlpha = 1;

    // 2. Escalera arquitectónica bocetada en perspectiva (diagonal derecha -> centro-izquierda)
    g.strokeStyle = ink;
    g.lineWidth = 5;
    g.beginPath();
    // Largueros
    g.moveTo(275, 290); g.lineTo(422, 62);
    g.moveTo(350, 304); g.lineTo(476, 98);
    g.stroke();
    // Peldaños con trazo enérgico
    for (let s = 0; s < 7; s++) {
      const u = s / 6.2;
      const x1 = 285 + (418 - 285) * u;
      const y1 = 278 + (74 - 278) * u;
      const x2 = 355 + (472 - 355) * u;
      const y2 = 290 + (106 - 290) * u;
      g.lineWidth = 4.2;
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }

    // Chispita dorada sutil en la cima de la escalera (guiño FluxCore)
    g.fillStyle = accent;
    g.beginPath();
    g.arc(452, 66, 6, 0, Math.PI * 2);
    g.fill();

    // 3. Tipografía bocetada en cursiva: "Ediciones" / "Kantero"
    g.textAlign = 'center';
    g.textBaseline = 'middle';

    // Sombra sutil
    g.shadowColor = 'rgba(0, 229, 255, 0.28)';
    g.shadowBlur = 14;

    // Línea superior ("Ediciones")
    g.font = 'italic 900 84px Georgia, "Times New Roman", serif';
    g.fillStyle = ink;
    g.fillText(CONFIG.BRAND_TOP, W * 0.5, 360);
    g.lineWidth = 2.2;
    g.strokeStyle = subInk;
    g.strokeText(CONFIG.BRAND_TOP, W * 0.5 + 2, 360);

    // Línea inferior ("Kantero")
    g.font = 'italic 900 108px Georgia, "Times New Roman", serif';
    g.fillStyle = ink;
    g.fillText(CONFIG.BRAND_BOTTOM, W * 0.49, 456);
    g.strokeStyle = accent;
    g.lineWidth = 2.2;
    g.strokeText(CONFIG.BRAND_BOTTOM, W * 0.49 + 2, 456);

    // Subrayado rápido de grafito bajo las letras
    g.shadowBlur = 0;
    g.strokeStyle = 'rgba(56, 189, 248, 0.55)';
    g.lineWidth = 3.5;
    g.beginPath();
    g.moveTo(148, 506);
    g.quadraticCurveTo(380, 494, 622, 506);
    g.stroke();

    g.restore();
    return c;
  }

  /* =========================================================================
     MOTOR DE AUDIO SINTETIZADO (WEB AUDIO API)
     ========================================================================= */
  function isSoundAllowed() {
    if (!CONFIG.SOUND_ENABLED) return false;
    if (window.FluxState && window.FluxState.sound === false) return false;
    return true;
  }

  function getAudioContext() {
    if (!isSoundAllowed()) return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
      return audioCtx;
    } catch (_) {
      return null;
    }
  }

  function getNoiseBuffer(ac) {
    if (noiseBuffer && noiseBuffer.sampleRate === ac.sampleRate) return noiseBuffer;
    const length = Math.floor(ac.sampleRate * 1.4);
    const buffer = ac.createBuffer(1, length, ac.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    noiseBuffer = buffer;
    return buffer;
  }

  function stopAllAudio() {
    for (let i = 0; i < activeAudioNodes.length; i++) {
      try { activeAudioNodes[i].stop(); } catch (_) {}
      try { activeAudioNodes[i].disconnect(); } catch (_) {}
    }
    activeAudioNodes.length = 0;
  }

  // Ruido paso banda (2.5-4 kHz) modulado a ~27 Hz (trazo de grafito)
  function playPencilStrokeSound(durationSec) {
    const ac = getAudioContext();
    if (!ac || ac.state !== 'running') return;
    try {
      const now = ac.currentTime;
      const src = ac.createBufferSource();
      src.buffer = getNoiseBuffer(ac);
      src.loop = true;

      const bp = ac.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3250, now);
      bp.Q.setValueAtTime(1.85, now);

      const envGain = ac.createGain();
      const baseVol = 0.22 * CONFIG.SOUND_VOLUME;
      envGain.gain.setValueAtTime(0.001, now);
      envGain.gain.linearRampToValueAtTime(baseVol, now + 0.03);
      envGain.gain.setValueAtTime(baseVol, Math.max(now + 0.04, now + durationSec - 0.04));
      envGain.gain.linearRampToValueAtTime(0.001, now + durationSec);

      const modGain = ac.createGain();
      modGain.gain.setValueAtTime(0.65, now);
      const lfo = ac.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(27, now);
      const lfoDepth = ac.createGain();
      lfoDepth.gain.setValueAtTime(0.45, now);

      lfo.connect(lfoDepth);
      lfoDepth.connect(modGain.gain);

      src.connect(bp);
      bp.connect(modGain);
      modGain.connect(envGain);
      envGain.connect(ac.destination);

      src.start(now);
      lfo.start(now);
      src.stop(now + durationSec + 0.02);
      lfo.stop(now + durationSec + 0.02);
      activeAudioNodes.push(src, lfo);
    } catch (_) {}
  }

  // Golpe grave seco (170->40 Hz) + chasquido de punta rota + 2 rebotes agudos
  function playImpactBreakSound() {
    if (window.FluxState && window.FluxState.haptics && navigator.vibrate) {
      try { navigator.vibrate([18, 20, 35]); } catch (_) {}
    }
    const ac = getAudioContext();
    if (!ac || ac.state !== 'running') return;
    try {
      const now = ac.currentTime;
      const vol = CONFIG.SOUND_VOLUME;

      const thudOsc = ac.createOscillator();
      const thudGain = ac.createGain();
      thudOsc.type = 'triangle';
      thudOsc.frequency.setValueAtTime(170, now);
      thudOsc.frequency.exponentialRampToValueAtTime(40, now + 0.095);
      thudGain.gain.setValueAtTime(0.55 * vol, now);
      thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      thudOsc.connect(thudGain);
      thudGain.connect(ac.destination);
      thudOsc.start(now);
      thudOsc.stop(now + 0.12);
      activeAudioNodes.push(thudOsc);

      const snapSrc = ac.createBufferSource();
      snapSrc.buffer = getNoiseBuffer(ac);
      const snapHp = ac.createBiquadFilter();
      snapHp.type = 'bandpass';
      snapHp.frequency.setValueAtTime(3600, now);
      snapHp.Q.setValueAtTime(2.2, now);
      const snapGain = ac.createGain();
      snapGain.gain.setValueAtTime(0.001, now);
      snapGain.gain.linearRampToValueAtTime(0.65 * vol, now + 0.003);
      snapGain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
      snapSrc.connect(snapHp);
      snapHp.connect(snapGain);
      snapGain.connect(ac.destination);
      snapSrc.start(now);
      snapSrc.stop(now + 0.045);
      activeAudioNodes.push(snapSrc);

      const bounces = [
        { delay: 0.075, fStart: 3600, fEnd: 2700, amp: 0.16 * vol },
        { delay: 0.135, fStart: 4200, fEnd: 3200, amp: 0.08 * vol }
      ];
      for (let i = 0; i < bounces.length; i++) {
        const b = bounces[i];
        const t0 = now + b.delay;
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(b.fStart, t0);
        osc.frequency.exponentialRampToValueAtTime(b.fEnd, t0 + 0.022);
        g.gain.setValueAtTime(b.amp, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.026);
        osc.connect(g);
        g.connect(ac.destination);
        osc.start(t0);
        osc.stop(t0 + 0.03);
        activeAudioNodes.push(osc);
      }
    } catch (_) {}
  }

  /* =========================================================================
     GEOMETRÍA, LAYOUT RETINA Y TRAZOS DE LÁPIZ
     ========================================================================= */
  function resizeLayout() {
    dpr = Math.min(window.devicePixelRatio || 1, CONFIG.MAX_DPR);
    vw = window.innerWidth;
    vh = window.innerHeight;

    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (logoNaturalW > 0 && logoNaturalH > 0) {
      const targetW = logoNaturalW * CONFIG.LOGO_SCALE;
      const targetH = logoNaturalH * CONFIG.LOGO_SCALE;
      const maxW = vw * (1 - CONFIG.MIN_MARGIN * 2);
      const maxH = vh * (1 - CONFIG.MIN_MARGIN * 2);
      const fit = Math.min(1, maxW / targetW, maxH / targetH);

      drawW = Math.max(1, Math.round(targetW * fit));
      drawH = Math.max(1, Math.round(targetH * fit));
      drawX = Math.round((vw - drawW) / 2);
      drawY = Math.round((vh - drawH) / 2);

      maskCanvas.width = Math.round(drawW * dpr);
      maskCanvas.height = Math.round(drawH * dpr);
      maskCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

      compCanvas.width = Math.round(drawW * dpr);
      compCanvas.height = Math.round(drawH * dpr);
      compCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function getPencilPoint(t) {
    const T = CONFIG.TIMINGS;

    // 1. Entrada desde esquina inferior derecha (0-80 ms)
    if (t <= T.ENTER_END) {
      const p = easeOutCubic(clamp01(t / T.ENTER_END));
      const startX = vw + 48;
      const startY = vh + 48;
      const endX = drawX + drawW * 0.94;
      const endY = drawY + drawH * 0.60;
      return { x: startX + (endX - startX) * p, y: startY + (endY - startY) * p, drawing: false, lift: 1 - p, visible: true, alpha: 1 };
    }

    // 2. Fondo (escalera y engranaje): diagonal abajo-derecha -> arriba-izquierda (80-650 ms)
    if (t <= T.BG_END) {
      const p = clamp01((t - T.ENTER_END) / (T.BG_END - T.ENTER_END));
      const baseX = 0.90 - 0.62 * p;
      const baseY = 0.56 - 0.50 * p;
      const osc = Math.sin(p * Math.PI * 2 * 15.5);
      const amp = 0.25 + 0.08 * Math.sin(p * Math.PI);
      const nx = clamp01(baseX + osc * amp * 0.72);
      const ny = clamp01(baseY - osc * amp * 0.58);
      return { x: drawX + nx * drawW, y: drawY + ny * drawH, drawing: true, phase: 'bg', lift: 0, visible: true, alpha: 1 };
    }

    // 3a. "Ediciones" de derecha a izquierda (650-875 ms)
    if (t <= T.TEXT_MID) {
      const p = clamp01((t - T.BG_END) / (T.TEXT_MID - T.BG_END));
      const baseX = 0.97 - 0.94 * p;
      const baseY = 0.66;
      const osc = Math.sin(p * Math.PI * 2 * 9.5);
      return { x: drawX + clamp01(baseX + osc * 0.025) * drawW, y: drawY + clamp01(baseY + osc * 0.115) * drawH, drawing: true, phase: 'text', lift: 0, visible: true, alpha: 1 };
    }

    // 3b. "Kantero" de derecha a izquierda (875-1100 ms)
    if (t <= T.TEXT_END) {
      const p = clamp01((t - T.TEXT_MID) / (T.TEXT_END - T.TEXT_MID));
      const baseX = 0.97 - 0.94 * p;
      const baseY = 0.88;
      const osc = Math.sin(p * Math.PI * 2 * 9.5);
      return { x: drawX + clamp01(baseX + osc * 0.025) * drawW, y: drawY + clamp01(baseY + osc * 0.12) * drawH, drawing: true, phase: 'text', lift: 0, visible: true, alpha: 1 };
    }

    // 4. Viaje al punto final (1100-1180 ms)
    if (t < T.MOVE_DOT_END) {
      const p = easeInOutQuad(clamp01((t - T.TEXT_END) / (T.MOVE_DOT_END - T.TEXT_END)));
      const fromX = drawX + drawW * 0.03;
      const fromY = drawY + drawH * 0.88;
      const toX = drawX + drawW * 0.96;
      const toY = drawY + drawH * 0.90;
      const hop = Math.sin(p * Math.PI);
      return { x: fromX + (toX - fromX) * p, y: fromY + (toY - fromY) * p - hop * 14, drawing: false, lift: hop * 0.6, visible: true, alpha: 1 };
    }

    // 5. Retirada inmediata del lápiz roto (1180-1238 ms) -> desaparece por completo (CERO restos del lápiz)
    if (t < T.PENCIL_EXIT_END) {
      const pExit = easeInQuad(clamp01((t - T.IMPACT) / (T.PENCIL_EXIT_END - T.IMPACT)));
      return {
        x: drawX + drawW * 0.96 + pExit * (vw * 0.55 + 180),
        y: drawY + drawH * 0.90 - pExit * (vh * 0.45 + 160),
        drawing: false,
        lift: 0.4 + pExit * 1.2,
        visible: true,
        alpha: Math.max(0, 1 - pExit * 1.35)
      };
    }

    return { x: vw + 260, y: -260, drawing: false, lift: 1, visible: false, alpha: 0 };
  }

  function stampMaskSegment(x0, y0, x1, y1, phase) {
    const lx0 = x0 - drawX;
    const ly0 = y0 - drawY;
    const lx1 = x1 - drawX;
    const ly1 = y1 - drawY;
    const baseSize = Math.max(drawW, drawH);
    const width = phase === 'bg' ? baseSize * 0.16 : baseSize * 0.145;

    maskCtx.save();
    maskCtx.lineCap = 'round';
    maskCtx.lineJoin = 'round';
    maskCtx.strokeStyle = '#ffffff';
    maskCtx.lineWidth = width;
    maskCtx.beginPath();
    maskCtx.moveTo(lx0, ly0);
    maskCtx.lineTo(lx1, ly1);
    maskCtx.stroke();

    maskCtx.lineWidth = Math.max(2, width * 0.24);
    for (let i = -1; i <= 1; i += 2) {
      const off = i * width * 0.36;
      maskCtx.beginPath();
      maskCtx.moveTo(lx0 + off, ly0 - off * 0.4);
      maskCtx.lineTo(lx1 + off, ly1 - off * 0.4);
      maskCtx.stroke();
    }
    maskCtx.restore();
  }

  /* =========================================================================
     DIBUJO DEL LÁPIZ Y RESTOS EXCLUSIVOS DE CARBONCILLO (PUNTA ROTA + POLVO)
     ========================================================================= */
  function drawPencil(x, y, broken, lift, alpha) {
    if (alpha <= 0.01) return;
    const scale = Math.max(0.75, Math.min(1.25, Math.min(vw, vh) / 560));
    const len = 112 * scale;
    const w = 13 * scale;
    const tipLen = 22 * scale;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(-0.68);
    const s = 1 + lift * 0.08;
    ctx.scale(s, s);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
    ctx.shadowBlur = 8 * scale;
    ctx.shadowOffsetY = (4 + lift * 8) * scale;

    // Madera afilada
    ctx.beginPath();
    if (!broken) {
      ctx.moveTo(0, 0);
      ctx.lineTo(tipLen, -w / 2);
      ctx.lineTo(tipLen, w / 2);
    } else {
      const stub = tipLen * 0.42;
      ctx.moveTo(stub, -w * 0.16);
      ctx.lineTo(stub + 3 * scale, 0);
      ctx.lineTo(stub - 1 * scale, w * 0.17);
      ctx.lineTo(tipLen, w / 2);
      ctx.lineTo(tipLen, -w / 2);
    }
    ctx.closePath();
    ctx.fillStyle = '#e5be8a';
    ctx.fill();

    // Mina de grafito/carboncillo (solo antes de romperse)
    if (!broken) {
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tipLen * 0.38, -w * 0.19);
      ctx.lineTo(tipLen * 0.38, w * 0.19);
      ctx.closePath();
      ctx.fillStyle = '#1f2937';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 0.9 * scale;
      ctx.beginPath();
      ctx.moveTo(1.5 * scale, -0.5 * scale);
      ctx.lineTo(tipLen * 0.35, -w * 0.12);
      ctx.stroke();
    }

    // Cuerpo hexagonal del lápiz
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#f2be35';
    ctx.fillRect(tipLen, -w / 2, len, w / 3);
    ctx.fillStyle = '#dba01e';
    ctx.fillRect(tipLen, -w / 6, len, w / 3);
    ctx.fillStyle = '#b98212';
    ctx.fillRect(tipLen, w / 6, len, w / 3);

    // Casquillo metálico
    const ferX = tipLen + len;
    const ferW = 12 * scale;
    ctx.fillStyle = '#c5ccd4';
    ctx.fillRect(ferX, -w / 2, ferW, w);
    ctx.fillStyle = '#8b949e';
    ctx.fillRect(ferX + ferW * 0.25, -w / 2, 1.5 * scale, w);
    ctx.fillRect(ferX + ferW * 0.65, -w / 2, 1.5 * scale, w);

    // Goma de borrar
    ctx.fillStyle = '#e48594';
    roundedRectPath(ctx, ferX + ferW, -w / 2, 11 * scale, w, [0, 3 * scale, 3 * scale, 0]);
    ctx.fill();

    ctx.restore();
  }

  // SOLO restos de carboncillo/grafito de la punta rota + polvo fino (sin astillas de madera)
  function createCharcoalParticles(originX, originY) {
    const scale = Math.max(0.75, Math.min(1.25, Math.min(vw, vh) / 560));
    const list = [];
    const light = isLightTheme();

    // 1. La punta rota de carboncillo (fragmento principal triangular)
    list.push({
      kind: 'tip',
      x: originX,
      y: originY,
      vx: 155 * scale,
      vy: -225 * scale,
      rot: -0.68,
      vrot: 16,
      size: 9.5 * scale,
      color: light ? '#1e293b' : '#cbd5e1',
      stroke: light ? '#0f172a' : '#f8fafc'
    });

    // 2. Fragmentos irregulares de carboncillo (sin madera)
    const shardColors = light
      ? ['#111827', '#334155', '#475569']
      : ['#f8fafc', '#cbd5e1', '#94a3b8', '#bae6fd'];
    for (let i = 0; i < 14; i++) {
      const angle = -Math.PI * 0.95 + Math.random() * Math.PI * 1.45;
      const speed = (55 + Math.random() * 195) * scale;
      list.push({
        kind: 'crumb',
        x: originX + (Math.random() - 0.5) * 4,
        y: originY + (Math.random() - 0.5) * 4,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 55 * scale,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 22,
        size: (1.8 + Math.random() * 2.8) * scale,
        color: shardColors[i % shardColors.length]
      });
    }

    // 3. Nube de polvo fino de carboncillo
    for (let j = 0; j < 18; j++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (18 + Math.random() * 88) * scale;
      list.push({
        kind: 'dust',
        x: originX + (Math.random() - 0.5) * 6,
        y: originY + (Math.random() - 0.5) * 6,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 18 * scale,
        rot: 0,
        vrot: 0,
        size: (1.0 + Math.random() * 1.8) * scale,
        color: light ? 'rgba(30,41,59,0.72)' : 'rgba(226,232,240,0.78)'
      });
    }
    return list;
  }

  function updateAndDrawParticles(particles, dtSec, alpha) {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      if (p.kind === 'dust') {
        p.vx *= 0.94;
        p.vy = p.vy * 0.94 + 90 * dtSec;
      } else {
        p.vy += 740 * dtSec;
      }
      p.x += p.vx * dtSec;
      p.y += p.vy * dtSec;
      p.rot += p.vrot * dtSec;

      ctx.save();
      ctx.globalAlpha = p.kind === 'dust' ? alpha * 0.72 : alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);

      if (p.kind === 'tip') {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(p.size, -p.size * 0.36);
        ctx.lineTo(p.size * 0.85, p.size * 0.12);
        ctx.lineTo(p.size, p.size * 0.36);
        ctx.closePath();
        ctx.fillStyle = p.color;
        ctx.fill();
        ctx.strokeStyle = p.stroke;
        ctx.lineWidth = 0.8;
        ctx.stroke();
      } else if (p.kind === 'crumb') {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(-p.size * 0.7, -p.size * 0.4);
        ctx.lineTo(p.size * 0.6, -p.size * 0.55);
        ctx.lineTo(p.size * 0.75, p.size * 0.35);
        ctx.lineTo(-p.size * 0.45, p.size * 0.5);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  /* =========================================================================
     FINALIZACIÓN Y EVENTO PÚBLICO
     ========================================================================= */
  function releaseSplashBitmaps() {
    // Liberar bitmaps temporales tras los 1,5 s para cumplimiento estricto de Memoria P90 (<200 MB)
    try {
      maskCanvas.width = 1; maskCanvas.height = 1;
      compCanvas.width = 1; compCanvas.height = 1;
      canvas.width = 1; canvas.height = 1;
      if (logoSource && !logoIsOriginalImg) {
        logoSource.width = 1; logoSource.height = 1;
        logoSource = null;
      }
    } catch (_) {}
  }

  function finishSplash() {
    if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
    if (reducedTimer !== null) { clearTimeout(reducedTimer); reducedTimer = null; }
    stopAllAudio();
    overlay.style.opacity = '0';
    overlay.classList.add('is-hidden');
    releaseSplashBitmaps();
    window._canteroSplashDone = true;
    window.dispatchEvent(new CustomEvent('cantero-splash-end'));
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && !overlay.classList.contains('is-hidden')) {
      finishSplash();
    }
  });

  function drawLogoOnCtx(targetCtx, x, y, w, h) {
    if (!logoSource) return;
    targetCtx.save();
    // Si el usuario aporta su 44767.png original (negro con trazo blanco) sobre el fondo oscuro de FluxCore 3D,
    // usamos 'screen' para fundir el fondo negro del PNG con el degradado abisal de FluxCore sin recuadro!
    if (logoIsOriginalImg && !isLightTheme()) {
      targetCtx.globalCompositeOperation = 'screen';
    }
    targetCtx.drawImage(logoSource, x, y, w, h);
    targetCtx.restore();
  }

  /* =========================================================================
     BUCLE PRINCIPAL (1,5 s EXACTOS A 60 FPS)
     ========================================================================= */
  function startAnimation() {
    if (rafId !== null) cancelAnimationFrame(rafId);
    if (reducedTimer !== null) clearTimeout(reducedTimer);
    stopAllAudio();

    window._canteroSplashDone = false;
    overlay.classList.remove('is-hidden');
    overlay.style.opacity = '1';
    resizeLayout();

    const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      drawThemedBackground();
      drawLogoOnCtx(ctx, drawX, drawY, drawW, drawH);
      reducedTimer = setTimeout(finishSplash, CONFIG.REDUCED_MOTION_DURATION);
      return;
    }

    maskCtx.clearRect(0, 0, drawW, drawH);

    const T = CONFIG.TIMINGS;
    let startTime = null;
    let prevT = 0;
    let strokeAudioStarted = false;
    let impactTriggered = false;
    let particles = [];

    const dotX = drawX + drawW * 0.96;
    const dotY = drawY + drawH * 0.90;
    const dotRadius = Math.max(3.5, Math.min(7, drawW * 0.015));
    const dotColor = isLightTheme() ? '#0f172a' : '#fbbf24';

    function frame(now) {
      if (startTime === null) startTime = now;
      const t = now - startTime;
      const dtSec = Math.min(0.05, Math.max(0.001, (t - prevT) / 1000));

      if (!strokeAudioStarted && t >= T.ENTER_END) {
        strokeAudioStarted = true;
        playPencilStrokeSound((T.TEXT_END - T.ENTER_END) / 1000);
      }

      if (t > T.ENTER_END && prevT < T.TEXT_END) {
        const segStart = Math.max(prevT, T.ENTER_END);
        const segEnd = Math.min(t, T.TEXT_END);
        const steps = Math.max(1, Math.ceil((segEnd - segStart) / 6));
        let pA = getPencilPoint(segStart);
        for (let s = 1; s <= steps; s++) {
          const ts = segStart + ((segEnd - segStart) * s) / steps;
          const pB = getPencilPoint(ts);
          if (pA.drawing && pB.drawing && pA.phase === pB.phase) {
            stampMaskSegment(pA.x, pA.y, pB.x, pB.y, pB.phase);
          }
          pA = pB;
        }
      }

      if (!impactTriggered && t >= T.IMPACT) {
        impactTriggered = true;
        particles = createCharcoalParticles(dotX, dotY);
        playImpactBreakSound();
      }

      let shakeX = 0, shakeY = 0;
      if (t >= T.IMPACT && t < T.IMPACT + T.SHAKE_DUR) {
        const sp = 1 - (t - T.IMPACT) / T.SHAKE_DUR;
        const mag = 6.5 * sp * sp;
        shakeX = (Math.random() * 2 - 1) * mag;
        shakeY = (Math.random() * 2 - 1) * mag;
      }

      if (t >= T.PAUSE_END) {
        const fadeP = clamp01((t - T.PAUSE_END) / (T.FADE_END - T.PAUSE_END));
        overlay.style.opacity = String(1 - fadeP);
      }

      drawThemedBackground();

      ctx.save();
      if (shakeX !== 0 || shakeY !== 0) ctx.translate(shakeX, shakeY);

      if (t < T.IMPACT) {
        compCtx.clearRect(0, 0, drawW, drawH);
        compCtx.globalCompositeOperation = 'source-over';
        compCtx.drawImage(logoSource, 0, 0, drawW, drawH);
        compCtx.globalCompositeOperation = 'destination-in';
        compCtx.drawImage(maskCanvas, 0, 0, drawW, drawH);
        compCtx.globalCompositeOperation = 'source-over';

        ctx.save();
        if (logoIsOriginalImg && !isLightTheme()) ctx.globalCompositeOperation = 'screen';
        ctx.drawImage(compCanvas, drawX, drawY, drawW, drawH);
        ctx.restore();
      } else {
        drawLogoOnCtx(ctx, drawX, drawY, drawW, drawH);
        // Punto y final fuerte con ligero halo
        ctx.save();
        ctx.shadowColor = dotColor;
        ctx.shadowBlur = 10;
        ctx.beginPath();
        ctx.arc(dotX, dotY, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.fill();
        ctx.restore();
      }

      // Lápiz (desaparece completamente antes de 1240 ms)
      const pt = getPencilPoint(t);
      if (pt.visible) {
        drawPencil(pt.x, pt.y, impactTriggered, pt.lift, pt.alpha);
      }

      // Restos exclusivos de carboncillo de la punta rota
      if (impactTriggered && particles.length > 0) {
        const partAlpha = clamp01(1 - (t - T.IMPACT) / (T.FADE_END - T.IMPACT + 120));
        updateAndDrawParticles(particles, dtSec, partAlpha);
      }

      ctx.restore();

      prevT = t;
      if (t < CONFIG.TOTAL_DURATION) {
        rafId = requestAnimationFrame(frame);
      } else {
        finishSplash();
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  /* =========================================================================
     CARGA DEL LOGOTIPO (44767.png ORIGINAL -> RESPALDO PROCEDURAL INSTANTÁNEO)
     ========================================================================= */
  let booted = false;
  function loadLogoAndStart() {
    if (logoSource) {
      startAnimation();
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    let settled = false;

    const useFallback = () => {
      if (settled) return;
      settled = true;
      const fb = buildFallbackSketchLogo();
      logoSource = fb;
      logoIsOriginalImg = false;
      logoNaturalW = fb.width;
      logoNaturalH = fb.height;
      startAnimation();
    };

    img.onload = () => {
      if (settled) return;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        settled = true;
        logoSource = img;
        logoIsOriginalImg = true;
        logoNaturalW = img.naturalWidth;
        logoNaturalH = img.naturalHeight;
        startAnimation();
      } else {
        useFallback();
      }
    };
    img.onerror = useFallback;

    // Timeout corto de seguridad por si el archivo tarda o no existe
    setTimeout(() => { if (!settled) useFallback(); }, 350);
    img.src = CONFIG.LOGO_SRC;
  }

  window.addEventListener('resize', function () {
    if (!overlay.classList.contains('is-hidden')) resizeLayout();
  }, { passive: true });

  window.replayCanteroSplash = function (options) {
    if (options && typeof options.sound === 'boolean') CONFIG.SOUND_ENABLED = options.sound;
    if (options && typeof options.theme === 'string') CONFIG.THEME = options.theme;
    getAudioContext();
    loadLogoAndStart();
  };

  window.CanteroSplash = {
    replay: window.replayCanteroSplash,
    setSound: function (enabled) { CONFIG.SOUND_ENABLED = !!enabled; },
    config: CONFIG
  };

  if (!booted) {
    booted = true;
    loadLogoAndStart();
  }
})();
