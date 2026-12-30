// A permissive WebGL2 context for running the graph without a GPU: every call succeeds, and draws
// are recorded (program, instance count, the instance data last uploaded).

export interface Draw {
  /** The vertex shader's source, to tell passes apart. */
  vs: string;
  instances: number;
  data: Float32Array | null;
}

export interface GlMock {
  gl: WebGL2RenderingContext;
  draws: Draw[];
  /** Calls to texStorage2D (width, height), as the membrane's targets are made. */
  targets: [number, number][];
  errors: string[];
}

export function makeGl(): GlMock {
  const draws: Draw[] = [];
  const targets: [number, number][] = [];
  const errors: string[] = [];
  let id = 0;
  const obj = (kind: string, extra: object = {}) => ({ kind, id: ++id, ...extra });
  const data = new Map<unknown, Float32Array>();
  let buffer: unknown = null;
  let program: { vs?: string } | null = null;
  const base: Record<string, unknown> = {
    getExtension: (name: string) =>
      name === "KHR_parallel_shader_compile" ? null : { name, loseContext() {} },
    getParameter: () => 4096,
    isContextLost: () => false,
    createBuffer: () => obj("buffer"),
    bindBuffer: (_t: number, b: unknown) => {
      buffer = b;
    },
    bufferData: (_t: number, d: ArrayBufferView) => {
      if (d instanceof Float32Array) {
        if (d.some((v) => !Number.isFinite(v))) errors.push("non-finite value in a buffer");
        data.set(buffer, d.slice());
      }
    },
    createShader: (type: number) => obj("shader", { type }),
    shaderSource: (s: { src?: string }, src: string) => {
      s.src = src;
    },
    createProgram: () => obj("program", { shaders: [] as { type: number; src?: string }[] }),
    attachShader: (p: { shaders: unknown[] }, s: unknown) => p.shaders.push(s),
    getProgramParameter: () => true,
    getShaderParameter: () => true,
    getUniformLocation: () => obj("uniform"),
    useProgram: (p: { shaders: { type: number; src?: string }[]; vs?: string }) => {
      program = p;
      p.vs = p.shaders.find((s) => s.type === 0x8b31)?.src ?? "";
    },
    createVertexArray: () => obj("vao"),
    createTexture: () => obj("texture"),
    createFramebuffer: () => obj("framebuffer"),
    createRenderbuffer: () => obj("renderbuffer"),
    checkFramebufferStatus: () => 0x8cd5,
    texStorage2D: (_t: number, _l: number, _f: number, w: number, h: number) => {
      targets.push([w, h]);
    },
    drawArraysInstanced: (_m: number, _f: number, _c: number, instances: number) => {
      draws.push({ vs: program?.vs ?? "", instances, data: data.get(buffer) ?? null });
    },
    drawArrays: () => {
      draws.push({ vs: program?.vs ?? "", instances: 1, data: null });
    },
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
  };
  const gl = new Proxy(base, {
    get(target, key: string) {
      if (key in target) return target[key];
      // Constants (upper case) are numbers; anything else is a method that does nothing.
      if (/^[A-Z0-9_]+$/.test(key)) return 0x1000 + key.length;
      return () => undefined;
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, draws, targets, errors };
}
