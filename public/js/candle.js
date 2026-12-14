/*
 * The candle: a flame that flickers and leans, and its light dancing on the dark around it.
 *
 * The flicker and lean follow the Briidges fire element (Ember speed). They are written to
 * --flick (0 to 1, how bright the flame is now) and --fx (-1 to 1, how far it leans) on the
 * candle, so the flame and the wax can follow them in CSS. The light around the flame is a
 * small port of the Briidges fire field: a warm glow from the flame, soft patches of light
 * drifting upward. Its colours are read from the Briidges --el-fire and --el-light tokens, so
 * the light follows Day and Night.
 *
 * EG.candle(button) wires one candle. Add "is-lit" to the button to light it.
 */
(function () {
  'use strict';

  const VERT = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

  const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFlick;
uniform float uFlame;
uniform float uLit;
uniform vec2 uSrc;   // the flame's centre, in pixels from the bottom left
uniform vec3 uFire;  // --el-fire
uniform vec3 uGold;  // --el-light
out vec4 fragColor;

float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i, w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), w.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), w.x), w.y);
}
float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }

void main() {
  vec2 frag = gl_FragCoord.xy;
  float t = uTime, fl = uFlick, lit = uLit;
  vec2 q = (frag - 0.5 * uRes) / uRes.y, p01 = frag / uRes;
  vec2 src = (uSrc - 0.5 * uRes) / uRes.y + vec2(uFlame * 0.05, 0.0);
  // Ember: the gentlest of the three fires
  float heat = 0.62;
  // the light swells in reach as the candle catches, rather than switching on
  float reach = 0.45 + 0.55 * lit;
  float r = length((q - src) * vec2(0.85, 1.0)) / reach;
  float glow = exp(-r * (2.9 - heat * 1.1)) * (0.5 + 0.5 * fl);
  // its light moving on the dark: soft patches drifting upward, brighter as the flame flares
  float n = fbm(vec2(q.x * 1.6 + uFlame * 0.8, q.y * 1.2 - t * (0.3 + 0.35 * heat)));
  float dance = smoothstep(0.42, 0.88, n) * exp(-r * 1.6) * (0.35 + 0.65 * fl);
  float I = (glow * heat * 0.85 + dance * 0.45 * heat) * lit;
  // dull red at the edge of the light, the fire colour in its body, gold where it is strongest
  vec3 col = uFire, red = uFire * vec3(0.5, 0.16, 0.1), gold = mix(uGold, vec3(1.0), 0.25);
  vec3 c = mix(red, mix(col, gold, smoothstep(0.45, 1.0, I)), smoothstep(0.04, 0.45, I));
  // fade to nothing well before the edges, so the light has no frame
  vec2 e = (frag - uSrc) / uRes * vec2(2.0, 1.7);
  float edge = 1.0 - smoothstep(0.45, 1.0, length(e));
  float a = I * 0.75 * edge;
  float grain = (fract(52.9829189 * fract(dot(frag, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  fragColor = clamp(vec4(c * a, a) + grain, 0.0, 1.0);
}`;

  function setupField(canvas) {
    let gl = null;
    try { gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false }); } catch { gl = null; }
    if (!gl) return null;
    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    try {
      const prog = gl.createProgram();
      gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'aPos');
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const U = {};
      ['uRes', 'uTime', 'uFlick', 'uFlame', 'uLit', 'uSrc', 'uFire', 'uGold'].forEach((n) => { U[n] = gl.getUniformLocation(prog, n); });
      return {
        draw({ time, flick, flame, lit, src, fire, gold }) {
          gl.viewport(0, 0, canvas.width, canvas.height);
          gl.useProgram(prog);
          gl.bindVertexArray(vao);
          gl.uniform2f(U.uRes, canvas.width, canvas.height);
          gl.uniform1f(U.uTime, time);
          gl.uniform1f(U.uFlick, flick);
          gl.uniform1f(U.uFlame, flame);
          gl.uniform1f(U.uLit, lit);
          gl.uniform2f(U.uSrc, src[0], src[1]);
          gl.uniform3f(U.uFire, fire[0], fire[1], fire[2]);
          gl.uniform3f(U.uGold, gold[0], gold[1], gold[2]);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      };
    } catch (error) {
      console.warn('[candle] no light field:', error.message);
      return null;
    }
  }

  // A CSS colour token as [r, g, b] from 0 to 1, resolved by the browser (hex, rgb() or color-mix()).
  let probe = null;
  function tokenRgb(name, fallback) {
    if (!probe) {
      probe = document.createElement('span');
      probe.hidden = true;
      document.body.appendChild(probe);
    }
    probe.style.color = `var(${name}, ${fallback})`;
    const m = getComputedStyle(probe).color.match(/[\d.]+/g);
    return m ? m.slice(0, 3).map((v) => Number(v) / 255) : [1, 0.58, 0.4];
  }

  function candle(button) {
    const canvas = button.querySelector('.candle-field');
    const flameEl = button.querySelector('.candle-flame');
    const wick = button.querySelector('.candle-wick');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const field = canvas ? setupField(canvas) : null;
    if (!field) button.classList.add('no-field');

    let raf = 0, last = 0, T = 0, flick = 0.6, flame = 0, lit = 0, litAt = 0, src = [0, 0];
    let fire = [1, 0.58, 0.4], gold = [0.88, 0.66, 0.3];
    const readColours = () => {
      fire = tokenRgb('--el-fire', '#FF9466');
      gold = tokenRgb('--el-light', '#E0A84D');
    };
    readColours();
    // Day and Night change the tokens: follow them, whether the system or the person changes it
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { readColours(); start(); });
    document.addEventListener('eg:theme', () => { readColours(); start(); });

    function size() {
      if (!field) return;
      const r = canvas.getBoundingClientRect();
      if (!r.width) return;
      const d = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(r.width * d);
      canvas.height = Math.round(r.height * d);
      // the flame's centre, from the canvas's bottom left, in canvas pixels
      // measured from the wick, since the flame itself is scaled while it catches
      const w = wick.getBoundingClientRect();
      const fx = (w.left + w.width / 2 - r.left) * d;
      const fy = (r.bottom - w.top + flameEl.offsetHeight * 0.38) * d;
      src = [fx, fy];
    }

    function frame(now) {
      raf = 0;
      if (!button.isConnected || !button.offsetParent) return;   // the step has moved on
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
      last = now;
      if (reduced.matches) {
        flick = 0.7; flame = 0; lit = 1;
      } else {
        T += dt;
        // Briidges fire, Ember speed: three slow waves make the flicker, two the lean
        const spd = 0.6;
        const f = 0.55 + 0.2 * Math.sin(T * 6.1 * spd) + 0.13 * Math.sin(T * 10.7 * spd + 1.3) + 0.12 * Math.sin(T * 2.3 * spd + 0.4);
        flick += (Math.max(0, Math.min(1, f)) - flick) * Math.min(1, dt * 9);
        flame = 0.16 * Math.sin(T * 0.9 * spd) + 0.07 * Math.sin(T * 2.3 * spd + 1);
        // the light takes a moment to grow once the wick catches
        const k = Math.min(1, (now - litAt) / 1600);
        lit = k * k * (3 - 2 * k);
      }
      button.style.setProperty('--flick', flick.toFixed(3));
      button.style.setProperty('--fx', (flame / 0.23).toFixed(3));
      if (field) field.draw({ time: T, flick, flame, lit, src, fire, gold });
      if (!reduced.matches) raf = requestAnimationFrame(frame);
    }

    function start() {
      if (!button.classList.contains('is-lit')) return;
      if (!litAt) litAt = performance.now();
      size();
      if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
    }

    new MutationObserver(start).observe(button, { attributes: true, attributeFilter: ['class'] });
    // when the candle's step shows again, or the window changes size, pick the loop back up
    if ('ResizeObserver' in window) new ResizeObserver(start).observe(button);
    reduced.addEventListener?.('change', start);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });
    start();
  }

  window.EG = window.EG || {};
  window.EG.candle = candle;
})();
