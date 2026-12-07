// Draws the 3D map with WebGL: the ground's tiles with their pictures, lines, and the vehicle.
import { TRIANGLES } from './ground'
import { type Matrix, type Vector, shifted } from './matrix'

/** A line. */
export interface Line {
  /** Where it goes. */
  points: readonly Vector[]
  /** Its colour (0 to 1: red, green, blue). */
  colour: Vector
}

/** A tile, on the graphics card. */
interface Drawn { corners: WebGLBuffer, texture: WebGLTexture }

/** The shapes' program: a place and where it is on a picture; a picture, or a colour. */
const VERTEX = `#version 300 es
layout(location = 0) in vec3 place;
layout(location = 1) in vec2 spot;
uniform mat4 matrix;
out vec2 at;
void main() {
  at = spot;
  gl_Position = matrix * vec4(place, 1.0);
}`

const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 at;
uniform sampler2D picture;
uniform vec4 colour;
out vec4 result;
void main() {
  result = colour.a > 0.0 ? vec4(colour.rgb, 1.0) : texture(picture, at);
}`

/** The vehicle: triangles, nose along x, right side along y, belly along z; the two sides in two colours. */
const VEHICLE = {
  left: [1, 0, 0, -0.8, -0.7, 0.1, -0.5, 0, -0.15], right: [1, 0, 0, -0.5, 0, -0.15, -0.8, 0.7, 0.1],
}

/** The colours of its sides. */
const SIDES = { left: [1, 0.35, 0.3], right: [0.35, 0.9, 0.5] } as const

/** The ground whose picture isn't there yet. */
const NO_PICTURE = Uint8Array.of(38, 52, 44, 255)

/** Where a line is drawn, so that it is wide (px). */
const WIDE = [-2, -1, 0, 1, 2].flatMap(x => [-2, -1, 0, 1, 2].map(y => [x, y] as const)).filter(spot => Math.hypot(...spot) < 2.5)

/** The numbers of a corner, and how many of them are its place. */
const [NUMBERS, PLACE] = [5, 3]

/**
 * A program of the graphics card's.
 *
 * @param gl what draws
 * @returns the program
 */
function programOf(gl: WebGL2RenderingContext): WebGLProgram {
  const program = gl.createProgram();
  ([[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const).forEach(([kind, source]) => {
    const shader = gl.createShader(kind)!
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  })
  gl.linkProgram(program)

  return program
}

/** What draws the 3D map. */
export class Painter {
  private readonly program: WebGLProgram
  private readonly triangles: WebGLBuffer
  private readonly loose: WebGLBuffer
  private readonly tiles = new Map<string, Drawn>()

  /**
   * What draws on a canvas.
   *
   * @param gl the canvas's WebGL
   */
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = programOf(gl)
    this.triangles = gl.createBuffer()
    this.loose = gl.createBuffer()
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triangles)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, TRIANGLES, gl.STATIC_DRAW)
    gl.enable(gl.DEPTH_TEST)
    gl.enableVertexAttribArray(0)
  }

  /**
   * Puts a tile of the ground there, without its picture.
   *
   * @param key its name
   * @param corners its corners
   */
  ground(key: string, corners: Float32Array): void {
    const { gl } = this
    const drawn = this.tiles.get(key) ?? { corners: gl.createBuffer(), texture: gl.createTexture() }
    gl.bindBuffer(gl.ARRAY_BUFFER, drawn.corners)
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW)

    if (!this.tiles.has(key)) {
      gl.bindTexture(gl.TEXTURE_2D, drawn.texture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, NO_PICTURE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    }
    this.tiles.set(key, drawn)
  }

  /**
   * Gives a tile its picture.
   *
   * @param key its name
   * @param picture the picture
   */
  picture(key: string, picture: ImageBitmap): void {
    const { gl } = this
    const drawn = this.tiles.get(key)
    if (drawn === undefined) {
      return
    }
    gl.bindTexture(gl.TEXTURE_2D, drawn.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  }

  /**
   * Takes the tiles away that aren't wanted any more.
   *
   * @param keys the names of those that are
   */
  keep(keys: ReadonlySet<string>): void {
    const gone = [...this.tiles].filter(([key]) => !keys.has(key))
    gone.forEach(([key, { corners, texture }]) => {
      this.gl.deleteBuffer(corners)
      this.gl.deleteTexture(texture)
      this.tiles.delete(key)
    })
  }

  /**
   * Draws the ground.
   *
   * @param matrix where it is seen from
   */
  paintGround(matrix: Matrix): void {
    const { gl } = this
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
    gl.clearColor(0.36, 0.5, 0.66, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    this.use(matrix, null)
    gl.enableVertexAttribArray(1)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.triangles)
    const size = NUMBERS * Float32Array.BYTES_PER_ELEMENT
    this.tiles.forEach(({ corners, texture }) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, corners)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.vertexAttribPointer(0, PLACE, gl.FLOAT, false, size, 0)
      gl.vertexAttribPointer(1, NUMBERS - PLACE, gl.FLOAT, false, size, PLACE * Float32Array.BYTES_PER_ELEMENT)
      gl.drawElements(gl.TRIANGLES, TRIANGLES.length, gl.UNSIGNED_SHORT, 0)
    })
    gl.disableVertexAttribArray(1)
  }

  /**
   * Draws a line.
   *
   * @param matrix where it is seen from
   * @param line the line
   */
  paintLine(matrix: Matrix, line: Line): void {
    const numbers = line.points.flat()
    const { drawingBufferWidth, drawingBufferHeight } = this.gl
    // (A line of WebGL's is a pixel wide: it is drawn again beside itself.)
    WIDE.forEach(([x, y]) => {
      this.use(shifted(matrix, 2 * x / drawingBufferWidth, 2 * y / drawingBufferHeight), line.colour)
      this.shape(numbers, this.gl.LINE_STRIP)
    })
  }

  /**
   * Draws the vehicle.
   *
   * @param matrix where it is seen from, and where and how it is
   */
  paintVehicle(matrix: Matrix): void {
    this.use(matrix, SIDES.left)
    this.shape(VEHICLE.left, this.gl.TRIANGLES)
    this.use(matrix, SIDES.right)
    this.shape(VEHICLE.right, this.gl.TRIANGLES)
  }

  /** Lets the graphics card go. */
  close(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }

  /**
   * Has the next shapes drawn somehow.
   *
   * @param matrix where they are seen from
   * @param colour their colour; null for their pictures
   */
  private use(matrix: Matrix, colour: Vector | null): void {
    const { gl, program } = this
    gl.useProgram(program)
    gl.uniformMatrix4fv(gl.getUniformLocation(program, 'matrix'), false, matrix)
    gl.uniform4f(gl.getUniformLocation(program, 'colour'), ...colour ?? [0, 0, 0] as const, colour === null ? 0 : 1)
  }

  /**
   * Draws a shape.
   *
   * @param numbers the places
   * @param mode how they are joined
   */
  private shape(numbers: readonly number[], mode: number): void {
    const { gl } = this
    gl.bindBuffer(gl.ARRAY_BUFFER, this.loose)
    gl.bufferData(gl.ARRAY_BUFFER, Float32Array.from(numbers), gl.DYNAMIC_DRAW)
    gl.vertexAttribPointer(0, PLACE, gl.FLOAT, false, 0, 0)
    gl.drawArrays(mode, 0, numbers.length / PLACE)
  }
}

/**
 * Gives a canvas as many pixels as the screen has for it.
 *
 * @param canvas the canvas
 * @param width how wide it is on the page
 * @param height how high
 */
export function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number): void {
  const [wide, high] = [width, height].map(length => Math.round(length * window.devicePixelRatio)) as [number, number]
  // (Setting them empties the canvas, so only when they change.)
  if (canvas.width !== wide || canvas.height !== high) {
    Object.assign(canvas, { width: wide, height: high })
  }
}
