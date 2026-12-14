"use client";

import { useEffect, useRef } from "react";
import styles from "./aurora.module.css";

/**
 * A slow, flowing gradient in the brand colours, drawn with WebGL (one small fragment shader).
 * - Moving the pointer over it leaves ripples, like a finger drawn through water: each movement drops
 *   a small "stone" on the path, whose ring spreads out, bends the picture under it and fades.
 * - Pauses when the tab is hidden or the canvas is off screen.
 * - Draws one still frame when the visitor prefers reduced motion.
 * - Falls back to a CSS gradient (always underneath) when WebGL is not available.
 * Not used during the test itself, so it never competes with the camera recording for the CPU.
 */
const VERT = `attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}`;

/** Most ripples that can run at once (fewer on devices with a small shader limit). */
const MAX_DROPS = 48;
/** Ripple tuning: how fast a ring spreads (screen heights per second) and how long it lives (seconds). */
const SPEED = 0.16;
const LIFE = 3.4;

const frag = (drops: number) => `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
#define N ${drops}
uniform vec2 r;uniform float t;uniform float lt;
uniform vec4 dr[N]; // x, y (same space as p), age in seconds, strength (0 = unused)
vec2 h(vec2 p){p=vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3)));return -1.+2.*fract(sin(p)*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p),u=f*f*(3.-2.*f);
return mix(mix(dot(h(i),f),dot(h(i+vec2(1,0)),f-vec2(1,0)),u.x),mix(dot(h(i+vec2(0,1)),f-vec2(0,1)),dot(h(i+vec2(1,1)),f-vec2(1,1)),u.x),u.y);}
float fbm(vec2 p){float v=0.,a=.55;for(int i=0;i<4;i++){v+=a*n(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}
vec3 aurora(vec2 p,vec2 uv){
float s=t*.045;
vec2 q=vec2(fbm(p*1.1+vec2(s,-s*.7)),fbm(p*1.1+vec2(3.1-s*.8,1.3+s)));
vec2 w=vec2(fbm(p*1.3+1.8*q+vec2(1.7,9.2)+s*1.2),fbm(p*1.3+1.8*q+vec2(8.3,2.8)-s));
float f=fbm(p*1.2+2.2*w);
vec3 pink=vec3(.992,.165,.514),plum=vec3(.42,.07,.32),deep=vec3(.08,.045,.07),yel=vec3(1.,.86,.16),peach=vec3(1.,.55,.45);
float a=f*1.6+q.x*.9+w.y*.5;
vec3 c;
if(lt<.5){
 c=deep;
 c=mix(c,plum,smoothstep(-.6,.2,w.x*1.4+q.y*.8)*.9);
 c=mix(c,pink,smoothstep(-.15,.55,a)*.85);
 c=mix(c,peach,smoothstep(.35,.85,a+w.x*.3)*.55);
 c=mix(c,yel,smoothstep(.6,1.05,a+q.y*.4)*.6);
 c*=1.-.38*pow(length(uv-vec2(.4,.45)),1.5);
}else{
 c=vec3(1.,.975,.968);
 c=mix(c,vec3(1.,.9,.94),smoothstep(-.6,.2,w.x*1.4+q.y*.8)*.8);
 c=mix(c,vec3(.99,.68,.83),smoothstep(-.1,.7,a)*.32);
 c=mix(c,vec3(1.,.92,.66),smoothstep(.35,.95,a+w.x*.3)*.55);
}
return c;
}
void main(){
vec2 uv=gl_FragCoord.xy/r;
vec2 p=(gl_FragCoord.xy-.5*r)/min(r.x,r.y);
// Ripples: each drop sends out a soft ring of a few broad waves. They push the picture sideways (refraction)
// and catch a little light on one side of each crest, like the surface of water. Rings fade in and out slowly.
vec2 disp=vec2(0.);float shine=0.;
for(int i=0;i<N;i++){
 vec4 d=dr[i];
 if(d.w<=0.||d.z<0.||d.z>${LIFE.toFixed(1)})continue;
 vec2 v=p-d.xy;float dist=length(v)+1e-4;
 float x=dist-d.z*${SPEED.toFixed(2)};
 float life=d.z/${LIFE.toFixed(1)};
 float env=exp(-x*x*38.)*smoothstep(0.,.12,life)*(1.-smoothstep(.35,1.,life))*d.w/(1.+dist*2.);
 float ph=x*36.;
 vec2 dir=v/dist;
 disp+=dir*sin(ph)*env;
 shine+=cos(ph)*env*dot(dir,vec2(-.55,.83));
}
vec3 c=aurora(p+disp*.055,uv);
c+=shine*(lt<.5?.15:.07);
float g=fract(sin(dot(gl_FragCoord.xy+fract(t)*31.,vec2(12.9898,78.233)))*43758.5453);
c+=(g-.5)*(lt<.5?.025:.018);
gl_FragColor=vec4(c,1.);
}`;

export default function Aurora({ tone = "dark", className }: { tone?: "dark" | "light"; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const gl = cv.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power", preserveDrawingBuffer: true });
    if (!gl || gl.isContextLost()) return;
    const sh = (type: number, src: string) => {
      const x = gl.createShader(type)!;
      gl.shaderSource(x, src);
      gl.compileShader(x);
      return gl.getShaderParameter(x, gl.COMPILE_STATUS) ? x : null;
    };
    const vs = sh(gl.VERTEX_SHADER, VERT);
    // Each ripple takes one uniform slot; leave room for the others.
    const DROPS = Math.max(8, Math.min(MAX_DROPS, (gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number) - 8));
    const fs = sh(gl.FRAGMENT_SHADER, frag(DROPS));
    if (!vs || !fs) return;
    const pr = gl.createProgram()!;
    gl.attachShader(pr, vs);
    gl.attachShader(pr, fs);
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
    gl.useProgram(pr);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const uR = gl.getUniformLocation(pr, "r");
    const uT = gl.getUniformLocation(pr, "t");
    const uD = gl.getUniformLocation(pr, "dr");
    gl.uniform1f(gl.getUniformLocation(pr, "lt"), tone === "light" ? 1 : 0);

    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The gradient is soft, so drawing it at a fraction of the screen's pixels looks the same and costs far less.
    const scale = Math.min(devicePixelRatio || 1, 2) * 0.5;
    const size = () => {
      const w = Math.max(1, Math.round(cv.clientWidth * scale));
      const h = Math.max(1, Math.round(cv.clientHeight * scale));
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
        gl.viewport(0, 0, w, h);
      }
      gl.uniform2f(uR, w, h);
    };
    // Ripples: a ring of drops (x, y, birth time in ms, strength), the oldest replaced first.
    // Drops are spaced in time so a ring is never replaced while it can still be seen.
    const drops = new Float32Array(DROPS * 4);
    const born = new Float64Array(DROPS);
    const out = new Float32Array(DROPS * 4);
    const GAP_MS = (LIFE * 1000) / DROPS;
    let next = 0;
    let lastDrop = -1e9;
    const drop = (x: number, y: number, strength: number) => {
      drops.set([x, y, 0, strength], next * 4);
      born[next] = performance.now();
      lastDrop = born[next];
      next = (next + 1) % DROPS;
      wake();
    };
    /** The pointer position in the shader's space: centred, one unit = the shorter side of the canvas. */
    const toP = (e: PointerEvent) => {
      const b = cv.getBoundingClientRect();
      const fx = (e.clientX - b.left) / Math.max(1, b.width);
      const fy = 1 - (e.clientY - b.top) / Math.max(1, b.height);
      if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
      const m = Math.min(b.width, b.height) || 1;
      return { x: ((fx - 0.5) * b.width) / m, y: ((fy - 0.5) * b.height) / m };
    };
    // The ripple source glides after the pointer (it does not jump with each mouse event), and its
    // speed is smoothed, so the trail is an even, soft wake instead of a line of separate rings.
    const tip = { x: 0, y: 0, tx: 0, ty: 0, on: false, speed: 0, at: 0, dx: 0, dy: 0 };
    const onMove = (e: PointerEvent) => {
      const q = toP(e);
      if (!q) return void (tip.on = false);
      if (!tip.on) Object.assign(tip, { x: q.x, y: q.y, dx: q.x, dy: q.y, speed: 0 });
      Object.assign(tip, { tx: q.x, ty: q.y, on: true });
      wake();
    };
    const onDown = (e: PointerEvent) => {
      const q = toP(e);
      if (q) drop(q.x, q.y, 1.1);
    };
    const glide = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - (tip.at || now)) / 1000));
      tip.at = now;
      if (!tip.on) return;
      const k = 1 - Math.exp(-dt * 9);
      const px = tip.x;
      const py = tip.y;
      tip.x += (tip.tx - tip.x) * k;
      tip.y += (tip.ty - tip.y) * k;
      const v = Math.hypot(tip.x - px, tip.y - py) / dt;
      tip.speed += (v - tip.speed) * (1 - Math.exp(-dt * 6));
      const moved = Math.hypot(tip.x - tip.dx, tip.y - tip.dy);
      if (now - lastDrop >= GAP_MS && moved >= 0.01 && tip.speed > 0.05) {
        drop(tip.x, tip.y, Math.min(0.85, 0.25 + tip.speed * 0.55));
        tip.dx = tip.x;
        tip.dy = tip.y;
      }
    };
    const start = performance.now() - Math.random() * 40000;
    let raf = 0;
    let visible = true;
    const frame = () => {
      raf = 0;
      size();
      const now = performance.now();
      glide(now);
      for (let i = 0; i < DROPS; i++) {
        const age = (now - born[i]) / 1000;
        const alive = drops[i * 4 + 3] > 0 && age <= LIFE;
        out[i * 4] = drops[i * 4];
        out[i * 4 + 1] = drops[i * 4 + 1];
        out[i * 4 + 2] = age;
        out[i * 4 + 3] = alive ? drops[i * 4 + 3] : 0;
      }
      gl.uniform4fv(uD, out);
      gl.uniform1f(uT, (now - start) / 1000);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      cv.dataset.ready = "1";
      if (!still && visible && document.visibilityState === "visible") raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (!raf && visible && document.visibilityState === "visible") raf = requestAnimationFrame(frame);
    };
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) wake();
    });
    io.observe(cv);
    const ro = new ResizeObserver(() => (still ? frame() : wake()));
    ro.observe(cv);
    document.addEventListener("visibilitychange", wake);
    if (!still) {
      addEventListener("pointermove", onMove, { passive: true });
      addEventListener("pointerdown", onDown, { passive: true });
    }
    frame();
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      document.removeEventListener("visibilitychange", wake);
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerdown", onDown);
      // Free what this run made; the context itself stays with the canvas (React may run this effect again on it).
      gl.deleteBuffer(buf);
      gl.deleteProgram(pr);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      delete cv.dataset.ready;
    };
  }, [tone]);

  return (
    <div className={`${styles.aurora} ${tone === "light" ? styles.light : styles.dark} ${className ?? ""}`} aria-hidden="true">
      <canvas ref={ref} className={styles.canvas} />
    </div>
  );
}
