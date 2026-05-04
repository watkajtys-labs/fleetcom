import * as shaders from './shaders';

export class WebGLEngine {
  gl: WebGL2RenderingContext;
  
  programs: {
    line: WebGLProgram;
    solid: WebGLProgram;
    point: WebGLProgram;
    grid: WebGLProgram;
  };

  // Line buffer: [x, y, r, g, b, a, length, dashOn, dashTotal] -> 9 floats per vertex
  lineData = new Float32Array(500000 * 9); 
  lineCount = 0;
  lineVBO: WebGLBuffer;
  lineVAO: WebGLVertexArrayObject;

  // Solid buffer: [x, y, r, g, b, a] -> 6 floats per vertex
  solidData = new Float32Array(500000 * 6);
  solidCount = 0;
  solidVBO: WebGLBuffer;
  solidVAO: WebGLVertexArrayObject;

  // Point buffer: [x, y, r, g, b, a, size] -> 7 floats per vertex
  pointData = new Float32Array(500000 * 7);
  pointCount = 0;
  pointVBO: WebGLBuffer;
  pointVAO: WebGLVertexArrayObject;

  // Quad for background
  gridVAO: WebGLVertexArrayObject;
  gridVBO: WebGLBuffer;

  matrix = new Float32Array(9);
  invMatrix = new Float32Array(9);
  zoom = 1.0;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL2 not supported');
    this.gl = gl;

    this.programs = {
      line: this.createProgram(shaders.lineVertShader, shaders.lineFragShader),
      solid: this.createProgram(shaders.solidVertShader, shaders.solidFragShader),
      point: this.createProgram(shaders.pointVertShader, shaders.pointFragShader),
      grid: this.createProgram(shaders.gridVertShader, shaders.gridFragShader),
    };

    // --- Line VAO ---
    this.lineVAO = gl.createVertexArray()!;
    this.lineVBO = gl.createBuffer()!;
    gl.bindVertexArray(this.lineVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this.lineData, gl.DYNAMIC_DRAW);
    const lineStride = 9 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, lineStride, 0); // pos
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, lineStride, 2 * 4); // color
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, lineStride, 6 * 4); // length
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, lineStride, 7 * 4); // dash
    
    // --- Solid VAO ---
    this.solidVAO = gl.createVertexArray()!;
    this.solidVBO = gl.createBuffer()!;
    gl.bindVertexArray(this.solidVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.solidVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this.solidData, gl.DYNAMIC_DRAW);
    const solidStride = 6 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, solidStride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, solidStride, 2 * 4);

    // --- Point VAO ---
    this.pointVAO = gl.createVertexArray()!;
    this.pointVBO = gl.createBuffer()!;
    gl.bindVertexArray(this.pointVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pointVBO);
    gl.bufferData(gl.ARRAY_BUFFER, this.pointData, gl.DYNAMIC_DRAW);
    const pointStride = 7 * 4;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, pointStride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, pointStride, 2 * 4);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, pointStride, 6 * 4);

    // --- Grid VAO ---
    this.gridVAO = gl.createVertexArray()!;
    this.gridVBO = gl.createBuffer()!;
    gl.bindVertexArray(this.gridVAO);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.gridVBO);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,  1, -1,  -1, 1,
      -1,  1,  1, -1,   1, 1
    ]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 2 * 4, 0);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  createProgram(vsSource: string, fsSource: string) {
    const gl = this.gl;
    const vs = gl.createShader(gl.VERTEX_SHADER)!;
    gl.shaderSource(vs, vsSource);
    gl.compileShader(vs);
    if (!gl.getShaderParameter(vs, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(vs)!);

    const fs = gl.createShader(gl.FRAGMENT_SHADER)!;
    gl.shaderSource(fs, fsSource);
    gl.compileShader(fs);
    if (!gl.getShaderParameter(fs, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(fs)!);

    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog)!);
    
    return prog;
  }

  setCamera(cx: number, cy: number, zoom: number, width: number, height: number) {
    this.zoom = zoom;
    // Map bounds: we want (cx, cy) in center.
    // Width in world units = width_pixels / zoom?
    // In original SVG, viewBox was:
    // x = cx - 50/zoom
    // width = 100/zoom
    // So 100 world units matches the container's width/height based on preserveAspectRatio="xMidYMid slice"
    // The exact scaling depends on the container width vs height.
    
    // In SVG slice, the smaller ratio scales up to fill. Let's just create an orthographic matrix.
    const aspect = width / height;
    
    // If slice, the axis that has a larger proportion will have more world units visible.
    // SVG width="100/zoom" height="100/zoom" slice means the 100x100 box is scaled uniformly to cover the viewport.
    // So scale factor is max(width / (100/zoom), height / (100/zoom))
    const scaleFactor = Math.max(width, height) / (100 / zoom);
    const visibleWorldWidth = width / scaleFactor;
    const visibleWorldHeight = height / scaleFactor;

    const left = cx - visibleWorldWidth / 2;
    const right = cx + visibleWorldWidth / 2;
    const top = cy - visibleWorldHeight / 2;
    const bottom = cy + visibleWorldHeight / 2;

    this.matrix = this.orthographic(left, right, bottom, top);
    this.invMatrix = this.inverse3x3(this.matrix);
  }

  orthographic(left: number, right: number, bottom: number, top: number) {
    return new Float32Array([
      2 / (right - left), 0, 0,
      0, 2 / (top - bottom), 0,
      -(right + left) / (right - left), -(top + bottom) / (top - bottom), 1
    ]);
  }

  inverse3x3(m: Float32Array) {
    const a00 = m[0], a01 = m[1], a02 = m[2];
    const a10 = m[3], a11 = m[4], a12 = m[5];
    const a20 = m[6], a21 = m[7], a22 = m[8];

    const b01 = a22 * a11 - a12 * a21;
    const b11 = -a22 * a10 + a12 * a20;
    const b21 = a21 * a10 - a11 * a20;

    const det = a00 * b01 + a01 * b11 + a02 * b21;
    if (!det) return m;

    const invDet = 1.0 / det;
    const out = new Float32Array(9);
    out[0] = b01 * invDet;
    out[1] = (-a22 * a01 + a02 * a21) * invDet;
    out[2] = (a12 * a01 - a02 * a11) * invDet;
    out[3] = b11 * invDet;
    out[4] = (a22 * a00 - a02 * a20) * invDet;
    out[5] = (-a12 * a00 + a02 * a10) * invDet;
    out[6] = b21 * invDet;
    out[7] = (-a21 * a00 + a01 * a20) * invDet;
    out[8] = (a11 * a00 - a01 * a10) * invDet;
    return out;
  }

  beginFrame() {
    this.lineCount = 0;
    this.solidCount = 0;
    this.pointCount = 0;
  }

  addLine(x1: number, y1: number, x2: number, y2: number, r: number, g: number, b: number, a: number, dashOn: number = 0, dashTotal: number = 0) {
    if (this.lineCount * 9 * 2 >= this.lineData.length) return;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    
    let offset = this.lineCount * 9 * 2;
    
    this.lineData[offset++] = x1; this.lineData[offset++] = y1;
    this.lineData[offset++] = r; this.lineData[offset++] = g; this.lineData[offset++] = b; this.lineData[offset++] = a;
    this.lineData[offset++] = 0; this.lineData[offset++] = dashOn; this.lineData[offset++] = dashTotal;

    this.lineData[offset++] = x2; this.lineData[offset++] = y2;
    this.lineData[offset++] = r; this.lineData[offset++] = g; this.lineData[offset++] = b; this.lineData[offset++] = a;
    this.lineData[offset++] = len; this.lineData[offset++] = dashOn; this.lineData[offset++] = dashTotal;

    this.lineCount++;
  }

  addLineString(points: {x: number, y: number}[], r: number, g: number, b: number, a: number, dashOn: number = 0, dashTotal: number = 0) {
    let accumulatedLength = 0;
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i+1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const len = Math.sqrt(dx * dx + dy * dy);

        if (this.lineCount * 9 * 2 >= this.lineData.length) break;
        let offset = this.lineCount * 9 * 2;
        
        this.lineData[offset++] = p1.x; this.lineData[offset++] = p1.y;
        this.lineData[offset++] = r; this.lineData[offset++] = g; this.lineData[offset++] = b; this.lineData[offset++] = a;
        this.lineData[offset++] = accumulatedLength; this.lineData[offset++] = dashOn; this.lineData[offset++] = dashTotal;

        accumulatedLength += len;

        this.lineData[offset++] = p2.x; this.lineData[offset++] = p2.y;
        this.lineData[offset++] = r; this.lineData[offset++] = g; this.lineData[offset++] = b; this.lineData[offset++] = a;
        this.lineData[offset++] = accumulatedLength; this.lineData[offset++] = dashOn; this.lineData[offset++] = dashTotal;

        this.lineCount++;
    }
  }

  addCircleLines(cx: number, cy: number, r: number, rColor: number, gColor: number, bColor: number, a: number, segments: number = 32, dashOn: number = 0, dashTotal: number = 0) {
      const points = [];
      for (let i = 0; i <= segments; i++) {
          const theta = (i / segments) * Math.PI * 2;
          points.push({ x: cx + Math.cos(theta) * r, y: cy + Math.sin(theta) * r });
      }
      this.addLineString(points, rColor, gColor, bColor, a, dashOn, dashTotal);
  }

  addTriangle(x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, r: number, g: number, b: number, a: number) {
    if (this.solidCount * 6 * 3 >= this.solidData.length) return;
    let offset = this.solidCount * 6 * 3;
    
    this.solidData[offset++] = x1; this.solidData[offset++] = y1;
    this.solidData[offset++] = r; this.solidData[offset++] = g; this.solidData[offset++] = b; this.solidData[offset++] = a;

    this.solidData[offset++] = x2; this.solidData[offset++] = y2;
    this.solidData[offset++] = r; this.solidData[offset++] = g; this.solidData[offset++] = b; this.solidData[offset++] = a;

    this.solidData[offset++] = x3; this.solidData[offset++] = y3;
    this.solidData[offset++] = r; this.solidData[offset++] = g; this.solidData[offset++] = b; this.solidData[offset++] = a;

    this.solidCount++;
  }

  addPoint(x: number, y: number, r: number, g: number, b: number, a: number, size: number) {
    if (this.pointCount * 7 >= this.pointData.length) return;
    let offset = this.pointCount * 7;
    this.pointData[offset++] = x; this.pointData[offset++] = y;
    this.pointData[offset++] = r; this.pointData[offset++] = g; this.pointData[offset++] = b; this.pointData[offset++] = a;
    this.pointData[offset++] = size;
    this.pointCount++;
  }

  flush() {
    const gl = this.gl;
    
    // Clear
    gl.clearColor(0.0, 0.02, 0.04, 1.0); // very dark blue
    gl.clear(gl.COLOR_BUFFER_BIT);

    // Grid
    gl.useProgram(this.programs.grid);
    gl.uniformMatrix3fv(gl.getUniformLocation(this.programs.grid, "u_inverseMatrix"), false, this.invMatrix);
    gl.uniform1f(gl.getUniformLocation(this.programs.grid, "u_zoom"), this.zoom);
    gl.bindVertexArray(this.gridVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Points
    if (this.pointCount > 0) {
      gl.useProgram(this.programs.point);
      gl.uniformMatrix3fv(gl.getUniformLocation(this.programs.point, "u_matrix"), false, this.matrix);
      gl.uniform1f(gl.getUniformLocation(this.programs.point, "u_zoom"), this.zoom);
      gl.bindVertexArray(this.pointVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pointVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.pointData, 0, this.pointCount * 7);
      gl.drawArrays(gl.POINTS, 0, this.pointCount);
    }

    // Solids
    if (this.solidCount > 0) {
      gl.useProgram(this.programs.solid);
      gl.uniformMatrix3fv(gl.getUniformLocation(this.programs.solid, "u_matrix"), false, this.matrix);
      gl.bindVertexArray(this.solidVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.solidVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.solidData, 0, this.solidCount * 3 * 6);
      gl.drawArrays(gl.TRIANGLES, 0, this.solidCount * 3);
    }

    // Lines
    if (this.lineCount > 0) {
      gl.useProgram(this.programs.line);
      gl.uniformMatrix3fv(gl.getUniformLocation(this.programs.line, "u_matrix"), false, this.matrix);
      gl.bindVertexArray(this.lineVAO);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVBO);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.lineData, 0, this.lineCount * 2 * 9);
      gl.drawArrays(gl.LINES, 0, this.lineCount * 2);
    }
  }
}
