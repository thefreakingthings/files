const canvas = document.querySelector("#gl");
const params = new URLSearchParams(location.search);
const gl = params.has("nogl")
  ? null
  : canvas.getContext("webgl", {
      alpha: false,
      antialias: false,
      powerPreference: "high-performance",
    });

const init = () => {
  if (!gl) return false;

  const vertexSource = `
    attribute vec2 a_position;
    void main() {
      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  `;

  const fragmentSource = `
    precision highp float;

    uniform vec2 u_resolution;
    uniform vec2 u_pointer;
    uniform float u_time;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash(i);
      float b = hash(i + vec2(1.0, 0.0));
      float c = hash(i + vec2(0.0, 1.0));
      float d = hash(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float fbm(vec2 p) {
      float total = 0.0;
      float amp = 0.5;
      for (int i = 0; i < 4; i++) {
        total += amp * noise(p);
        p = p * 2.03 + 11.7;
        amp *= 0.5;
      }
      return total;
    }

    void main() {
      vec2 p = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);
      float t = u_time * 0.045;

      vec2 drift = vec2(fbm(p * 1.2 + t), fbm(p * 1.2 - t + 7.4));
      float field = fbm(p * 1.7 + drift * 1.6 + t * 0.5);

      vec3 base = vec3(0.047, 0.033, 0.037);
      vec3 wine = vec3(0.318, 0.122, 0.145);
      vec3 rose = vec3(0.851, 0.514, 0.498);
      vec3 ember = vec3(0.949, 0.706, 0.635);

      vec3 color = mix(base, wine, smoothstep(0.12, 0.82, drift.y) * 0.95);
      color = mix(color, rose, pow(smoothstep(0.3, 1.0, field), 1.7) * 0.6);
      color = mix(color, ember, pow(smoothstep(0.6, 1.0, field), 3.0) * 0.24);

      vec2 pointer = (u_pointer - 0.5) * vec2(1.0, -1.0);
      float halo = smoothstep(0.85, 0.0, length(p - pointer));
      color += rose * halo * 0.09;

      float vignette = smoothstep(1.4, 0.2, length(p));
      color *= mix(0.55, 1.0, vignette);

      float grain = hash(gl_FragCoord.xy + fract(u_time) * 37.0) - 0.5;
      color += grain * 0.07;

      gl_FragColor = vec4(color, 1.0);
    }
  `;

  const compile = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("Shader compile failed:", gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  };

  const vertexShader = compile(gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = compile(gl.FRAGMENT_SHADER, fragmentSource);

  if (!vertexShader || !fragmentShader) {
    if (vertexShader) gl.deleteShader(vertexShader);
    if (fragmentShader) gl.deleteShader(fragmentShader);
    return false;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
    return false;
  }

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("Program link failed:", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return false;
  }

  gl.useProgram(program);

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const resolution = gl.getUniformLocation(program, "u_resolution");
  const pointer = gl.getUniformLocation(program, "u_pointer");
  const time = gl.getUniformLocation(program, "u_time");

  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const target = [0.5, 0.5];
  const current = [0.5, 0.5];
  const frameInterval = 1000 / 24;
  const maxPixels = 600000;
  let lastFrame = 0;

  const resize = () => {
    const pixels = innerWidth * innerHeight;
    const scale = Math.min(devicePixelRatio || 1, 1, Math.sqrt(maxPixels / pixels));
    const width = Math.round(innerWidth * scale);
    const height = Math.round(innerHeight * scale);
    canvas.width = width;
    canvas.height = height;
    canvas.style.width = innerWidth + "px";
    canvas.style.height = innerHeight + "px";
    gl.viewport(0, 0, width, height);
    gl.uniform2f(resolution, width, height);
  };

  addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    target[0] = event.clientX / innerWidth;
    target[1] = 1 - event.clientY / innerHeight;
  });

  resize();

  const start = performance.now();

  const draw = (now) => {
    if (!reduced) requestAnimationFrame(draw);
    if (!reduced && now - lastFrame < frameInterval) return;
    const delta = lastFrame ? now - lastFrame : frameInterval;
    lastFrame = now;
    const ease = 1 - Math.pow(0.955, delta / frameInterval);
    current[0] += (target[0] - current[0]) * ease;
    current[1] += (target[1] - current[1]) * ease;
    gl.uniform1f(time, reduced ? 12 : (now - start) / 1000);
    gl.uniform2f(pointer, current[0], current[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  addEventListener("resize", () => {
    resize();
    if (reduced) draw(performance.now());
  });

  requestAnimationFrame(draw);
  return true;
};

if (!init()) {
  document.body.classList.add("no-gl");
}
