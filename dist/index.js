import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import * as React from 'react';
import CrazyGLWrapper, { useContent, useHeroAnimationFrame, useHeroReady } from '@crazygl/core';
import metadata from './metadata.json';
import './style.css';
/* ─────────────────────────────────────────────────────────────────────────
   Lightning Storm — branching procedural arcs over animated cloudbanks.

   Bolt construction
     A lightning bolt is a polyline from a sky-anchor down toward the
     ground, recursively perturbed at midpoint subdivision (the
     classic Devroye/Reeves "fractal lightning" pattern). We send a
     buffer of pre-computed bolt segments to the shader as a uniform
     array — each strike is 16 segments worth of (x0, y0, x1, y1) plus
     a per-segment intensity for the bolt's age fading out.

     New strikes are scheduled on a Poisson timer. Each strike is
     re-randomised on the CPU with a different starting x; the shader
     reads the active bolt and renders. After a strike finishes (~0.4s)
     the slot is recycled. Two simultaneous bolts maximum, so we never
     need to send more than 32 segments.

   Cloud flash
     The strike contributes a screen-wide flash term that's strongest
     near the bolt's midpoint and fades over ~0.4s — that's what the
     CLOUDS pick up to "light from inside."
   ───────────────────────────────────────────────────────────────────────── */
const MAX_SEGMENTS = 64; // 32 per concurrent bolt × 2 bolts
const MAX_BOLTS = 2;
const SEGMENTS_PER_BOLT = 32;
const VERT = `#version 300 es
in vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }`;
const FRAG = `#version 300 es
precision highp float;
out vec4 outColor;

uniform vec2  u_resolution;
uniform float u_time;
uniform vec2  u_input;
uniform float u_inputActive;

uniform vec3  u_skyTop;
uniform vec3  u_skyBottom;
uniform vec3  u_cloudColor;
uniform vec3  u_boltColor;
uniform vec3  u_flashColor;

uniform float u_cloudDensity;
uniform float u_cloudSpeed;
uniform float u_thickness;
uniform float u_bloom;

uniform vec4  u_segments[${MAX_SEGMENTS}];   // (x0, y0, x1, y1) in fragUV space
uniform vec3  u_boltMeta[${MAX_BOLTS}];      // (intensity, midX, midY)

const float PI = 3.14159265359;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}
float vNoise(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1, 0)), u.x),
	           mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), u.x), u.y);
}
float fbm(vec2 p) {
	float v = 0.0, a = 0.55;
	for (int i = 0; i < 5; i++) {
		v += a * vNoise(p);
		p = p * 2.07 + vec2(11.0, -7.0);
		a *= 0.5;
	}
	return v;
}

// Distance from point p to segment (a,b).
float sdSeg(vec2 p, vec2 a, vec2 b) {
	vec2 ba = b - a, pa = p - a;
	float t = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
	return length(pa - ba * t);
}

void main() {
	vec2 res = u_resolution;
	vec2 fragUV = (gl_FragCoord.xy - 0.5 * res) / min(res.x, res.y);

	// Sky gradient.
	float skyT = clamp(0.5 + fragUV.y, 0.0, 1.0);
	vec3 col = mix(u_skyBottom, u_skyTop, skyT);

	// Animated cloudbanks — fbm at two scales drifting horizontally.
	vec2 cloudP = fragUV * 1.4;
	cloudP.x += u_time * u_cloudSpeed * 0.10;
	float c1 = fbm(cloudP * 1.0);
	float c2 = fbm(cloudP * 2.3 + vec2(13.0, -7.0));
	float clouds = clamp((c1 * 0.7 + c2 * 0.4) * u_cloudDensity - 0.3, 0.0, 1.0);
	col = mix(col, u_cloudColor, clouds * 0.85);

	// Pointer parallax — clouds nudged a touch by the cursor.
	if (u_inputActive > 0.5) {
		float drag = (u_input.x - 0.5) * 0.05;
		col += u_cloudColor * fbm(cloudP * 1.2 + vec2(drag, 0.0)) * 0.06;
	}

	// Cloud flash from active bolts.
	for (int i = 0; i < ${MAX_BOLTS}; i++) {
		vec3 meta = u_boltMeta[i];
		float intensity = meta.x;
		if (intensity <= 0.0) continue;
		vec2 mid = meta.yz;
		float d = length(fragUV - mid);
		float flash = exp(-pow(d / 0.55, 2.0)) * intensity;
		col += u_flashColor * flash * 0.25 * (0.4 + 0.6 * clouds);
	}

	// Bolts. Walk every segment slot; 0-length segments contribute zero.
	float boltLight = 0.0;
	for (int i = 0; i < ${MAX_SEGMENTS}; i++) {
		vec4 seg = u_segments[i];
		vec2 a = seg.xy;
		vec2 b = seg.zw;
		if (length(b - a) < 1e-5) continue;
		// Determine which bolt this segment belongs to.
		int boltIdx = i / ${SEGMENTS_PER_BOLT};
		float boltAlpha = u_boltMeta[boltIdx].x;
		if (boltAlpha <= 0.0) continue;
		float d = sdSeg(fragUV, a, b);
		float core = exp(-pow(d / (0.0028 * u_thickness), 2.0));
		float halo = exp(-pow(d / (0.022 * u_thickness), 2.0)) * 0.30;
		boltLight += (core + halo) * boltAlpha;
	}
	// Bolt colour + bloom.
	col += u_boltColor * boltLight;
	col += u_boltColor * pow(boltLight, 2.0) * u_bloom * 0.5;

	// Vignette + grain.
	float r = length(fragUV);
	col *= 1.0 - smoothstep(0.65, 1.5, r) * 0.5;
	uvec2 g = uvec2(gl_FragCoord.xy) ^ uvec2(uint(u_time * 71.41));
	g = g * 1664525u + 1013904223u;
	g.x += g.y * 1664525u; g.y += g.x * 1664525u; g ^= (g >> 16u);
	col += (float(g.x & 0xFFu) / 255.0 - 0.5) * 0.012;

	outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
function parseHex(hex) {
    const h = hex.replace('#', '');
    const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(f, 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function compile(gl, t, s) {
    const sh = gl.createShader(t);
    gl.shaderSource(sh, s);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        console.error('[lightning-storm]', gl.getShaderInfoLog(sh));
        throw new Error('compile');
    }
    return sh;
}
// Recursive midpoint-displacement bolt path. For a straight segment a→b
// with displacement amount d, we insert a midpoint at (a+b)/2 + perp*d
// and recurse. After `depth` levels we have 2^depth segments. Returns
// a flat array of segment endpoints. Branchiness controls extra forks.
function buildBolt(ax, ay, bx, by, depth, branchiness, segments) {
    if (depth === 0) {
        segments.push(ax, ay, bx, by);
        return;
    }
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy);
    const px = -dy / Math.max(len, 1e-6);
    const py = dx / Math.max(len, 1e-6);
    const off = (Math.random() - 0.5) * len * 0.35;
    const mxJ = mx + px * off;
    const myJ = my + py * off;
    buildBolt(ax, ay, mxJ, myJ, depth - 1, branchiness, segments);
    buildBolt(mxJ, myJ, bx, by, depth - 1, branchiness, segments);
    // Random branch — a new bolt fragment that exits at the midpoint
    // off the main path. Probability scales with branchiness.
    if (depth >= 2 && Math.random() < 0.35 * branchiness) {
        const branchAng = Math.atan2(dy, dx) + (Math.random() - 0.5) * 1.4;
        const branchLen = len * (0.3 + Math.random() * 0.4);
        const ex = mxJ + Math.cos(branchAng) * branchLen;
        const ey = myJ + Math.sin(branchAng) * branchLen;
        buildBolt(mxJ, myJ, ex, ey, depth - 1, branchiness, segments);
    }
}
function LightningStormHero(props) {
    const { size, input, reducedMotion, skyTop = '#03060e', skyBottom = '#0a0d18', cloudColor = '#26303c', boltColor = '#dff6ff', flashColor = '#a4d6ff', cloudDensity = 1, cloudSpeed = 0.4, frequency = 1, branchiness = 1, thickness = 1, bloom = 1, } = props;
    const content = useContent(props);
    useHeroReady(props);
    const canvasRef = React.useRef(null);
    const glRef = React.useRef(null);
    const programRef = React.useRef(null);
    const uRef = React.useRef({});
    const boltsRef = React.useRef([null, null]);
    // Schedule the first strike very early so the hero shows a bolt
    // almost immediately after mount (banner renders + first impressions).
    const nextStrikeRef = React.useRef(0.10);
    // Reusable buffers for uniform uploads.
    const segBuf = React.useRef(new Float32Array(MAX_SEGMENTS * 4));
    const metaBuf = React.useRef(new Float32Array(MAX_BOLTS * 3));
    React.useEffect(() => {
        const c = canvasRef.current;
        if (!c)
            return;
        const gl = c.getContext('webgl2', { antialias: false, alpha: false });
        if (!gl)
            return;
        glRef.current = gl;
        try {
            const p = gl.createProgram();
            gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
            gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FRAG));
            gl.linkProgram(p);
            if (!gl.getProgramParameter(p, gl.LINK_STATUS))
                throw new Error('link');
            programRef.current = p;
            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            const loc = gl.getAttribLocation(p, 'a_position');
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
            for (const n of ['u_resolution', 'u_time', 'u_input', 'u_inputActive', 'u_skyTop', 'u_skyBottom', 'u_cloudColor', 'u_boltColor', 'u_flashColor', 'u_cloudDensity', 'u_cloudSpeed', 'u_thickness', 'u_bloom']) {
                uRef.current[n] = gl.getUniformLocation(p, n);
            }
            uRef.current['u_segments[0]'] = gl.getUniformLocation(p, 'u_segments[0]');
            uRef.current['u_boltMeta[0]'] = gl.getUniformLocation(p, 'u_boltMeta[0]');
            gl.useProgram(p);
        }
        catch { }
    }, []);
    React.useEffect(() => {
        const c = canvasRef.current, gl = glRef.current;
        if (!c || !gl)
            return;
        const dpr = Math.min(size.dpr, 2);
        const w = Math.max(1, Math.floor(size.width * dpr)), h = Math.max(1, Math.floor(size.height * dpr));
        if (c.width !== w)
            c.width = w;
        if (c.height !== h)
            c.height = h;
        gl.viewport(0, 0, w, h);
    }, [size.width, size.height, size.dpr]);
    const eff = reducedMotion ? 0 : frequency;
    useHeroAnimationFrame(props.rootRef, ({ elapsed }) => {
        const gl = glRef.current, p = programRef.current, c = canvasRef.current;
        if (!gl || !p || !c)
            return;
        // Schedule new strikes — Poisson with rate = frequency strikes/sec.
        if (eff > 0 && elapsed >= nextStrikeRef.current) {
            // Find a free slot.
            let slot = -1;
            for (let i = 0; i < MAX_BOLTS; i++) {
                const b = boltsRef.current[i];
                if (!b) {
                    slot = i;
                    break;
                }
                if (elapsed - b.startTime > b.duration) {
                    slot = i;
                    break;
                }
            }
            if (slot >= 0) {
                const aspect = c.width / c.height;
                // Bolt anchor at top of frame, somewhere randomly offset
                // from centre. End point at lower portion / off-bottom.
                const startX = (Math.random() - 0.5) * Math.min(0.7, aspect * 0.5);
                const startY = 0.50;
                const endX = startX + (Math.random() - 0.5) * 0.45;
                const endY = -0.50 - Math.random() * 0.20;
                const segments = [];
                buildBolt(startX, startY, endX, endY, 5, branchiness, segments);
                // Cap segments to allowed pool.
                while (segments.length > SEGMENTS_PER_BOLT * 4) {
                    segments.length = SEGMENTS_PER_BOLT * 4;
                }
                boltsRef.current[slot] = {
                    startTime: elapsed,
                    // Longer visible duration than reality — real lightning
                    // is ~50ms; we stretch to ~0.7s so the user actually
                    // sees the strike on a hero capture / quick glance.
                    duration: 0.55 + Math.random() * 0.30,
                    segments,
                    midX: (startX + endX) * 0.5,
                    midY: (startY + endY) * 0.5,
                };
            }
            // Schedule next strike — exponential interval with mean 1/freq.
            const mean = 1.0 / Math.max(eff, 0.1);
            const interval = -Math.log(1 - Math.random() + 1e-6) * mean;
            nextStrikeRef.current = elapsed + interval;
        }
        // Pack segments + meta. Empty slots get 0-length segments.
        const seg = segBuf.current;
        const meta = metaBuf.current;
        seg.fill(0);
        meta.fill(0);
        for (let i = 0; i < MAX_BOLTS; i++) {
            const b = boltsRef.current[i];
            if (!b)
                continue;
            const age = elapsed - b.startTime;
            if (age > b.duration) {
                boltsRef.current[i] = null;
                continue;
            }
            // Intensity envelope — sharp rise + slow decay, plus a few
            // flicker pulses so the bolt looks like the real thing
            // (multiple rapid re-strikes within a single visible flash).
            const t01 = age / b.duration;
            // Slower decay so the bolt stays visible most of the duration.
            let intensity = Math.exp(-t01 * 2.6);
            intensity *= 0.8 + 0.2 * Math.sin(age * 80.0);
            intensity = Math.max(0, intensity);
            meta[i * 3 + 0] = intensity;
            meta[i * 3 + 1] = b.midX;
            meta[i * 3 + 2] = b.midY;
            // Copy segments into the slot.
            const offset = i * SEGMENTS_PER_BOLT * 4;
            const n = Math.min(b.segments.length, SEGMENTS_PER_BOLT * 4);
            for (let j = 0; j < n; j++) {
                seg[offset + j] = b.segments[j];
            }
        }
        gl.useProgram(p);
        const u = uRef.current;
        const [stR, stG, stB] = parseHex(skyTop);
        const [sbR, sbG, sbB] = parseHex(skyBottom);
        const [cR, cG, cB] = parseHex(cloudColor);
        const [boR, boG, boB] = parseHex(boltColor);
        const [flR, flG, flB] = parseHex(flashColor);
        gl.uniform2f(u.u_resolution, c.width, c.height);
        gl.uniform1f(u.u_time, elapsed);
        gl.uniform2f(u.u_input, input.x, input.y);
        gl.uniform1f(u.u_inputActive, input.active ? 1 : 0);
        gl.uniform3f(u.u_skyTop, stR, stG, stB);
        gl.uniform3f(u.u_skyBottom, sbR, sbG, sbB);
        gl.uniform3f(u.u_cloudColor, cR, cG, cB);
        gl.uniform3f(u.u_boltColor, boR, boG, boB);
        gl.uniform3f(u.u_flashColor, flR, flG, flB);
        gl.uniform1f(u.u_cloudDensity, cloudDensity);
        gl.uniform1f(u.u_cloudSpeed, cloudSpeed);
        gl.uniform1f(u.u_thickness, thickness);
        gl.uniform1f(u.u_bloom, bloom);
        gl.uniform4fv(u['u_segments[0]'], seg);
        gl.uniform3fv(u['u_boltMeta[0]'], meta);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    });
    return (_jsxs(_Fragment, { children: [_jsx("crazygl-stage", { style: { background: skyBottom }, children: _jsx("canvas", { ref: canvasRef, className: "crazygl-lightning-storm-canvas", "aria-hidden": "true" }) }), _jsx("crazygl-content", { children: content.node })] }));
}
export default function LightningStorm(props) {
    return _jsx(CrazyGLWrapper, { hero: LightningStormHero, metadata: metadata, ...props });
}
export { metadata };
