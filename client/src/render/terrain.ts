import { dungeonFloor } from '../../../shared/src/floors.js'
import { FIELD_MAP, fieldZone, getTile, hideoutSection, sideSection, inWitchRoom, inChiefRoom, MAPS, samePoint, SPAWN, tileNoise } from '../../../shared/src/map.js'
import type { Feature, MapId, Point } from '../../../shared/src/map.js'
import { HALF_H, HALF_W, project } from './geometry.js'

type Pen = CanvasRenderingContext2D
type Vertex = readonly [number, number]

export function poly(pen: Pen, color: string, points: readonly Vertex[], outline?: string) {
  pen.beginPath()
  pen.moveTo(...points[0])
  for (const point of points.slice(1)) pen.lineTo(...point)
  pen.closePath()
  pen.fillStyle = color
  pen.fill()
  if (outline) {
    pen.strokeStyle = outline
    pen.stroke()
  }
}

export function line(pen: Pen, color: string, points: readonly Vertex[], width = 1) {
  pen.beginPath()
  pen.moveTo(...points[0])
  for (const point of points.slice(1)) pen.lineTo(...point)
  pen.strokeStyle = color
  pen.lineWidth = width
  pen.stroke()
  pen.lineWidth = 1
}

export function oval(pen: Pen, color: string | CanvasGradient, x: number, y: number, rx: number, ry: number) {
  pen.beginPath()
  pen.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
  pen.fillStyle = color
  pen.fill()
}

export function diamond(pen: Pen, color: string, x: number, y: number, w: number, h: number, outline?: string) {
  poly(pen, color, [[x, y - h], [x + w, y], [x, y + h], [x - w, y]], outline)
}

function prism(pen: Pen, x: number, y: number, w: number, h: number, z: number, colors: readonly string[]) {
  const top = y - z
  poly(pen, colors[1], [[x - w, top], [x, top + h], [x, y + h], [x - w, y]], '#262b21')
  poly(pen, colors[2], [[x, top + h], [x + w, top], [x + w, y], [x, y + h]], '#262b21')
  diamond(pen, colors[0], x, top, w, h, '#262b21')
}

export function canvas(w: number, h: number) {
  const result = document.createElement('canvas')
  result.width = w
  result.height = h
  return result
}

const COLORS = {
  grass: ['#3b4a2e', '#3e4e31', '#425033', '#465536', '#4b5837', '#465134'],
  farmland: ['#5f4c2f', '#655132', '#6b5636', '#5c492d', '#685435'],
  forest: ['#2a3c27', '#2e412a', '#31452d', '#283925', '#34492f'],
  deadland: ['#4b463d', '#504b41', '#564f44', '#48433b', '#524c42'],
  outpost: ['#473f38', '#4d443c', '#524840', '#453e37', '#4f463e'],
  stone: ['#777760', '#7d7b63', '#827e66', '#77765e', '#808065'],
  path: ['#786641', '#7b6a47', '#82704b', '#7d6c45', '#85714d'],
  water: ['#2c4a47', '#2e4d4a', '#31504e', '#30504e', '#355450'],
  mire: ['#514b38', '#58503e', '#5c5440', '#534d3d', '#5a503e'],
  cave: ['#39392f', '#3d3b32', '#413d33', '#3b3931', '#424035'],
  crypt: ['#30383a', '#323b3e', '#343d3e', '#373f40', '#343a3c'],
}

function groundTile(pen: Pen, x: number, y: number, map: MapId) {
  const tile = getTile({ x, y }, map)!
  const tone = tileNoise(x, y, 2)
  const palette = COLORS[tile.ground]
  const color = palette[Math.floor(tone * palette.length)]
  const { x: px, y: py } = project({ x, y })
  pen.save()
  pen.translate(px, py)
  diamond(pen, color, 0, 0, HALF_W + 0.5, HALF_H + 0.4)

  if (map === 'manor') {
    const section = sideSection(map, { x,y })
    diamond(pen, section.color + '94', 0,0,HALF_W,HALF_H)
    if (section.id === 'garden') {
      if (tone > .40) {
        line(pen,'#453c36',[[-22,3],[-13,0],[-9,2],[1,-2],[9,0],[17,-3]],2)
        line(pen,'#baa174',[[-9,2],[-7,-3],[-4,-4]])
        line(pen,'#97875e',[[9,0],[12,3],[17,4]])
      }
    } else if (section.id === 'library') {
      const rug = x % 12 >= 3 && x % 12 <= 6
      diamond(pen,rug ? '#76354b' : '#594039',0,0,32,16)
      line(pen,rug ? '#b68c56' : '#735342',[[-32,0],[0,16],[32,0]])
      if (rug) diamond(pen,'#9f6466',0,0,6,3,'#cab17f')
    } else {
      const colors = ['#a86693','#548b93','#b38d64','#686baf']
      const glass = (x + y) % 9 < 2
      diamond(pen,glass ? colors[(x + 2*y)%4] : inWitchRoom({x,y}) ? '#66516c' : '#455362',0,0,32,16)
      line(pen,'#72818b',[[-32,0],[0,16],[32,0]])
      if (glass) line(pen,'#ddcda388',[[-17,-7],[15,8]])
    }
  } else if (map === 'hideout') {
    const section = hideoutSection({ x, y })
    diamond(pen, (inChiefRoom({ x, y }) ? '#a24329' : section.color) + '72', 0, 0, HALF_W, HALF_H)
    if (section.id === 'store') {
      for (const d of [-8, 0, 8]) line(pen, '#352b2090', [[-16+d, -8-d/2], [16+d, 8-d/2]])
      if (tone > .7) line(pen, '#ccaf6b83', [[-8,-1],[-2,-3],[3,-2]])
    } else if (tone > .35) {
      line(pen, '#382e2770', [[-22,1],[-10,-2],[-6,0],[1,-1]])
    }
  } else if (tile.ground === 'stone') {
    line(pen, '#504e3e91', [[-32, 0], [0, 16], [32, 0]])
    line(pen, '#a39a7860', [[-30, 0], [0, -15], [30, 0]])
    if (tone < .72) line(pen, '#5d5d4a88', [[-15, -7.5], [16, 8]])
    if (tone > .39) line(pen, '#a39a7860', [[-16, 8], [-1, .5], [15, -7.5]])
    if (tile.safe && y === 32 && x > 30 && x < 37) {
      line(pen, '#c0a874a0', [[-21, -5.5], [11, 10.5]], 1.3)
      diamond(pen, '#9c9067', 0, 0, 4, 2)
    }
    if (samePoint({ x, y }, SPAWN)) {
      diamond(pen, '#444a38', 0, 0, 27, 13, '#bcab76')
      diamond(pen, '#686b4c', 0, 0, 21, 10, '#909369')
      diamond(pen, '#bfa56e', 0, 0, 8, 4)
      line(pen, '#bfa56e', [[-15, 0], [15, 0]])
    }
  } else if (tile.ground === 'farmland') {
    // Plowed crop furrows with alternating ridge highlights and golden wheat sprouts.
    for (let i = -1; i <= 1; i++) {
      const o = i * 8
      line(pen, '#3b2d1b99', [[-16 + o * 0.5, -3 + o * 0.6], [10 + o * 0.5, 9 + o * 0.6]], 2.2)
      line(pen, '#8d734678', [[-15 + o * 0.5, -4.5 + o * 0.6], [11 + o * 0.5, 7.5 + o * 0.6]], 1.1)
    }
    if (tone > .28) {
      for (const [sx, sy] of [[-8, -2], [3, 2], [11, -3]]) {
        line(pen, '#c8a653aa', [[sx, sy], [sx - 1.5, sy - 6]], 1.2)
        line(pen, '#9cb04c99', [[sx, sy], [sx + 2, sy - 5]], 1.1)
      }
    }
  } else if (tile.ground === 'deadland') {
    line(pen, '#2b282466', [[-31, 0], [0, 15.5], [31, 0]])
    if (tone < .68) line(pen, '#2c272290', [[-13, -3], [-3, 1], [6, -2], [14, 3]])
    if (tone > .55) line(pen, '#887f6f52', [[-9, 5], [1, 2], [9, 6]])
  } else if (tile.ground === 'outpost') {
    line(pen, '#2c252066', [[-31, 0], [0, 15.5], [31, 0]])
    if (tone < .5) line(pen, '#7b6c5c55', [[-14, -4], [12, 6]])
    if (tone > .62) oval(pen, '#6e605060', -6 + 14 * tone, 3, 3, 1.3)
  } else if (tile.ground === 'water') {
    if (tone < .72) line(pen, '#83aaa62c', [[-15, 2], [-5, 2], [2, 0], [16, 0]])
    if (tone > .4) line(pen, '#1c3e4199', [[-11, 7], [3, 7], [9, 5]])
    if (getTile({ x: x + 1, y }, map)?.ground !== 'water') line(pen, '#628073', [[0, 15.5], [32, 0]], 2)
    if (getTile({ x, y: y + 1 }, map)?.ground !== 'water') line(pen, '#628073', [[-32, 0], [0, 15.5]], 2)
    if (getTile({ x: x - 1, y }, map)?.ground !== 'water') line(pen, '#64887b', [[-32, 0], [0, -15.5]], 2)
    if (getTile({ x, y: y - 1 }, map)?.ground !== 'water') line(pen, '#64887b', [[0, -15.5], [32, 0]], 2)
  } else if (tile.ground === 'crypt') {
    const floor = dungeonFloor(map)
    if (floor && floor.depth > 2) diamond(pen, floor.color + '11', 0, 0, HALF_W, HALF_H)
    line(pen, '#1c2629af', [[-32, 0], [0, 16], [32, 0]], 1.35)
    line(pen, '#78848744', [[-29, 0], [0, -14.5], [29, 0]])
    if (tone > .45) line(pen, '#20282b90', [[-15, -7.5], [-4, -2], [-4, 2], [12, 10]])
    if (tone < .17) diamond(pen, '#41494a', 0, 0, 9, 4.5, '#252d30')
  } else if (tile.ground === 'cave') {
    line(pen, '#22221e88', [[-31, 0], [0, 15.5], [31, 0]])
    if (tone < .7) line(pen, '#2625229b', [[-15, -1], [-4, -5], [2, -1], [12, 0], [19, 5]])
    oval(pen, '#6e644d5c', -11 + 23 * tone, 5, 3.2, 1.2)
    if (tone > .66) oval(pen, '#21241f9d', -7, -7, 3, 1.1)
  } else {
    line(pen, '#242e1d3a', [[-31, 0], [0, 15.5], [31, 0]])
    for (let i = 0; i < 4; i++) {
      const dx = (tileNoise(x, y, i + 6) - .5) * 39
      const dy = (tileNoise(x, y, i + 12) - .5) * (24 - Math.abs(dx) * .7)
      const hue = i % 2 === 0 ? (tile.ground === 'forest' ? '#58784a55' : '#b1a16d45') : '#1c291e78'
      if ((tile.ground === 'grass' || tile.ground === 'forest') && i < 2) {
        line(pen, hue, [[dx - 3, dy - 3], [dx, dy], [dx + 2, dy - 4]])
      } else {
        line(pen, hue, [[dx, dy], [dx + 3 + i, dy + 1]])
      }
    }
    if (tile.ground === 'grass' && tone > .88) {
      oval(pen, '#b1a480a0', -7, 4, 1.2, .85)
      oval(pen, '#c5ad7890', -5, 1, 1, .8)
    }
  }
  pen.restore()
}

export interface TerrainChunk {
  x: number
  y: number
  canvas: HTMLCanvasElement
}

export function drawTerrainChunks(map: MapId): TerrainChunk[] {
  const { size } = MAPS[map]
  const left = -size * HALF_W
  const top = project({ x: 0, y: 0 }).y - HALF_H
  const totalW = size * 2 * HALF_W
  const totalH = size * 2 * HALF_H
  const splits = size > 64 ? 2 : 1
  const chunkW = Math.ceil(totalW / splits)
  const chunkH = Math.ceil(totalH / splits)
  const chunks: TerrainChunk[] = []
  for (let cy = 0; cy < splits; cy++) {
    for (let cx = 0; cx < splits; cx++) {
      const ox = left + cx * chunkW
      const oy = top + cy * chunkH
      const w = Math.min(chunkW, left + totalW - ox)
      const h = Math.min(chunkH, top + totalH - oy)
      const texture = canvas(w, h)
      const pen = texture.getContext('2d')!
      pen.translate(-ox, -oy)
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const { x: px, y: py } = project({ x, y })
          if (px + HALF_W + 2 < ox || px - HALF_W - 2 > ox + w || py + HALF_H + 2 < oy || py - HALF_H - 2 > oy + h) continue
          groundTile(pen, x, y, map)
        }
      }
      if (map !== FIELD_MAP) {
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const feature = getTile({ x, y }, map)?.feature
            if (feature !== 'campfire' && feature !== 'torch' && feature !== 'gate' && feature !== 'stairsDown' && feature !== 'stairsUp') continue
            const point = project({ x, y })
            if (point.x + 110 < ox || point.x - 110 > ox + w || point.y + 70 < oy || point.y - 70 > oy + h) continue
            pen.save()
            pen.translate(point.x, point.y)
            pen.scale(1, .55)
            const light = pen.createRadialGradient(0, 0, 4, 0, 0, 104)
            light.addColorStop(0, '#e2a05560')
            light.addColorStop(.45, '#ce92532e')
            light.addColorStop(1, '#ce925300')
            oval(pen, light, 0, 0, 104, 104)
            pen.restore()
          }
        }
      }
      chunks.push({ x: ox, y: oy, canvas: texture })
    }
  }
  return chunks
}

function cedar(pen: Pen, variant: number) {
  oval(pen, '#18221b89', 7, 2, 30, 13)
  oval(pen, '#22301ba8', -4, 2, 15, 7)
  poly(pen, '#514332', [[-5, 3], [-4, -29], [3, -30], [5, 2], [0, 5]], '#273124')
  line(pen, '#8b7049', [[-2, 1], [-1, -15]])
  const dark = ['#283d2e', '#263c30', '#2d442f'][variant]
  const light = ['#526a43', '#4b6445', '#5a7044'][variant]
  const mid = ['#3b5438', '#375239', '#425b3a'][variant]
  for (const [y, width, h] of [[-19, 28, 47], [-34, 23, 34], [-48, 17, 32]]) {
    poly(pen, dark, [[0, y - h], [width, y], [8, y + 5], [2, y + 2], [-10, y + 6], [-width, y]], '#202d24')
    poly(pen, mid, [[0, y - h + 1], [2, y + 2], [-10, y + 6], [-width + 1, y]])
    poly(pen, light, [[0, y - h + 2], [-8, y - 2], [-18, y + 1], [-width + 2, y]])
    line(pen, '#81916a60', [[-width + 6, y - 2], [-width + 13, y - 3], [-7, y - 11]])
  }
}

function deadTree(pen: Pen, variant: number) {
  oval(pen, '#18191680', 5, 2, 22, 9)
  const tilt = (variant - 1) * 4
  poly(pen, '#4f4941', [[-6, 3], [-4, -25], [-1 + tilt, -46], [4 + tilt, -44], [5, -20], [6, 2], [0, 5]], '#272420')
  line(pen, '#7b7367', [[-2, 0], [-1, -24], [tilt, -42]], 1.4)
  line(pen, '#524b42', [[-2, -26], [-18, -38], [-23, -47]], 3)
  line(pen, '#524b42', [[2, -31], [18, -42], [24, -50]], 2.6)
  line(pen, '#686055', [[-12, -34], [-15, -45]], 1.8)
  line(pen, '#686055', [[12, -38], [14, -51]], 1.8)
  line(pen, '#524b42', [[tilt, -44], [tilt - 9, -58]], 2)
  line(pen, '#524b42', [[tilt + 2, -44], [tilt + 11, -56]], 1.8)
}

function fence(pen: Pen) {
  oval(pen, '#18201580', 2, 2, 24, 8)
  for (const x of [-18, 0, 18]) {
    poly(pen, '#6b5134', [[x - 3, 2], [x - 3, -21], [x + 3, -21], [x + 3, 2]], '#352718')
    line(pen, '#9c7a52', [[x - 1, 0], [x - 1, -19]])
  }
  for (const y of [-15, -7]) {
    poly(pen, '#82633f', [[-22, y - 2], [22, y - 2], [22, y + 2], [-22, y + 2]], '#3b2b1a')
    line(pen, '#b49063', [[-20, y - 1], [20, y - 1]])
  }
}

function gravestone(pen: Pen, variant: number) {
  oval(pen, '#181a1890', 3, 2, 16, 7)
  prism(pen, 0, 1, 13, 6, 4, ['#6d6b64', '#52524c', '#3c3d38'])
  if (variant === 1) {
    // Weathered stone cross
    poly(pen, '#7b7a72', [[-4, -2], [-4, -33], [4, -33], [4, -2]], '#333430')
    poly(pen, '#7b7a72', [[-12, -26], [12, -26], [12, -19], [-12, -19]], '#333430')
    line(pen, '#a3a197', [[-2, -31], [-2, -4]], 1.4)
  } else {
    poly(pen, '#77756d', [[-11, -2], [-11, -22], [-7, -29], [0, -32], [7, -29], [11, -22], [11, -2]], '#32332f')
    line(pen, '#a19f95', [[-8, -22], [-5, -27], [0, -30], [6, -27]], 1.4)
    line(pen, '#464741', [[-6, -18], [6, -18]], 1.4)
    line(pen, '#464741', [[-5, -13], [4, -13]], 1.2)
  }
}

function palisade(pen: Pen) {
  oval(pen, '#171915a0', 4, 2, 28, 11)
  for (const x of [-21, -11, 0, 11, 21]) {
    const h = 34 + ((x * 7) & 3) * 2
    poly(pen, '#634931', [[x - 5, 3], [x - 5, -h + 8], [x, -h], [x + 5, -h + 8], [x + 5, 3]], '#2c2015')
    line(pen, '#916e4a', [[x - 2, 1], [x - 2, -h + 8]], 1.4)
  }
  poly(pen, '#4a3522', [[-26, -15], [26, -15], [26, -10], [-26, -10]], '#241a10')
  line(pen, '#7e5d3e', [[-24, -14], [24, -14]])
}

function fortGate(pen: Pen) {
  oval(pen, '#151814b0', 4, 3, 29, 12)
  prism(pen, 0, 0, 19, 9, 44, ['#796e5c', '#5b5145', '#403c34'])
  prism(pen, 0, -44, 22, 10, 6, ['#8d816b', '#6d6354', '#4d483e'])
  line(pen, '#332920', [[10, -48], [10, -76]], 3)
  poly(pen, '#a84339', [[10, -75], [30, -68], [10, -58]], '#4d1f1b')
  line(pen, '#e5b874', [[12, -71], [24, -67]], 1.4)
  torch(pen, -14)
}

function barracks(pen: Pen) {
  oval(pen, '#161a158c', 8, 4, 44, 19)
  prism(pen, 0, 0, 36, 16, 8, ['#6b5d49', '#524737', '#3b342a'])
  prism(pen, 0, -7, 33, 14, 24, ['#7a5c42', '#644a34', '#4b3828'])
  poly(pen, '#7d3931', [[-39, -29], [-4, -66], [39, -29], [0, -14]], '#381b18')
  poly(pen, '#5f2924', [[-4, -66], [39, -29], [0, -14]], '#321715')
  line(pen, '#c99b62', [[-39, -29], [-4, -66], [39, -29]], 2.2)
  poly(pen, '#2b221c', [[-18, -19], [-9, -15], [-9, 1], [-18, -3]], '#1b1511')
}

function hideout(pen: Pen) {
  oval(pen, '#161914a8', 0, 2, 36, 13)
  poly(pen, '#524b3d', [[-28, 1], [-30, -24], [-21, -43], [0, -50], [22, -41], [30, -20], [27, 2], [0, 7]], '#292620')
  poly(pen, '#191a17', [[-14, 0], [-14, -27], [0, -35], [14, -27], [14, 0], [0, 4]])
  // Timber cross-beams & warning boards
  line(pen, '#6e4e30', [[-16, 1], [-16, -32], [16, -32], [16, 1]], 4.5)
  line(pen, '#a67b4d', [[-14, -31], [14, -31]], 1.8)
  line(pen, '#7a5938', [[-12, -16], [12, -22]], 3)
  line(pen, '#7a5938', [[-12, -23], [12, -15]], 3)
  torch(pen, -22)
}

function wall(pen: Pen) {
  oval(pen, '#171e1ab0', 6, 2, 31, 14)
  prism(pen, 0, 0, 27, 13, 7, ['#85846b', '#666753', '#4b5347'])
  prism(pen, 0, -6, 25, 12, 18, ['#777a65', '#676954', '#485346'])
  line(pen, '#978e72', [[-24, -18], [0, -6], [24, -18]])
  line(pen, '#3a4237', [[-13, -20], [-13, -13]])
  line(pen, '#3a4237', [[11, -19], [11, -12]])
  prism(pen, 0, -24, 28, 13, 5, ['#96917a', '#7b7762', '#606957'])
  line(pen, '#b0a283', [[-26, -29], [0, -41], [26, -29]])
}

function house(pen: Pen, great: boolean) {
  const width = great ? 43 : 34
  const top = great ? -104 : -74
  const eaves = great ? -47 : -33
  oval(pen, '#161a158c', 8, 4, width + 7, 20)
  prism(pen, 0, 0, width, 15, 7, ['#89816b', '#625b48', '#4b5144'])
  prism(pen, 0, -6, width - 4, 14, -eaves - 6, ['#9c8052', '#ab906a', '#786249'])
  line(pen, '#554435', [[-width + 8, eaves], [-width + 8, -7], [0, 8], [width - 5, -7]], 3)
  line(pen, '#513f2e', [[0, eaves + 12], [0, 8]], 4)

  poly(pen, '#47372b', [[-21, -20], [-13, -16], [-13, 2], [-21, -2]], '#392e23')
  line(pen, '#d6a66a', [[-20, -17], [-15, -14], [-15, -9]])
  poly(pen, '#d39f5f', [[12, -15], [24, -21], [24, -12], [12, -6]], '#4a3528')
  line(pen, '#6d4b33', [[18, -17], [18, -9]])
  prism(pen, -18, 4, 11, 5, 3, ['#a29779', '#776a57', '#514d42'])

  poly(pen, '#4f5f53', [[-width - 5, eaves + 2], [-6, top], [width + 5, eaves + 2], [0, eaves + 20]], '#283630')
  poly(pen, great ? '#555b4b' : '#4f6457', [[-width - 5, eaves + 2], [-6, top], [0, eaves + 20]], '#2d3a32')
  poly(pen, great ? '#363f39' : '#364840', [[-6, top], [width + 5, eaves + 2], [0, eaves + 20]], '#2c382f')
  line(pen, '#988668', [[-width - 6, eaves + 2], [-6, top - 2], [width + 6, eaves + 2]], 2.5)
  for (let i = 1; i <= 5; i++) {
    const t = i / 6
    const y = top + (eaves + 2 - top) * t
    line(pen, '#272e26b0', [[-6 - (width - 1) * t, y], [-6 + 6 * t, y + 18 * t], [-6 + (width + 11) * t, y]])
    line(pen, '#9a9a755f', [[-6 - (width - 1) * t, y + 1.3], [-6 + 6 * t, y + 18 * t + 1.3]])
  }
  line(pen, '#ac936c', [[-width - 6, eaves + 2], [0, eaves + 20], [width + 6, eaves + 2]], 2)
  if (great) diamond(pen, '#d1a26b', -2, eaves - 16, 6, 7, '#3a3025')
}

function rock(pen: Pen, variant: number) {
  const height = 20 + variant * 4
  oval(pen, '#1b211a96', 5, 3, 22, 10)
  poly(pen, '#6e7663', [[-17, -3], [-12, -height + 5], [1, -height], [15, -height + 5], [19, 0], [1, 8]], '#344238')
  poly(pen, '#4a574c', [[1, -12], [15, -height + 5], [19, 0], [1, 8]])
  poly(pen, '#596457', [[-17, -3], [-12, -height + 5], [1, -12], [1, 8]])
  line(pen, '#8e9276', [[-12, -height + 5], [1, -height], [15, -height + 5]])
  line(pen, '#9d9d6f', [[-16, 1], [-10, 0], [-6, 3]])
}

function lantern(pen: Pen) {
  const glow = pen.createRadialGradient(0, -24, 3, 0, -24, 25)
  glow.addColorStop(0, '#e39f4f8c')
  glow.addColorStop(1, '#e39f4f00')
  oval(pen, '#1d2317a8', 2, 2, 10, 5)
  prism(pen, 0, 0, 7, 3, 4, ['#9b8d70', '#6d6654', '#4a5444'])
  oval(pen, glow, 0, -24, 25, 25)
  line(pen, '#322d22', [[0, -5], [0, -28]], 3)
  line(pen, '#ab8050', [[-1, -7], [-1, -24]])
  prism(pen, 0, -22, 5, 3, 7, ['#ecc292', '#edb66c', '#bf7444'])
  diamond(pen, '#554636', 0, -30, 7, 4, '#252c22')
}

function marker(pen: Pen) {
  oval(pen, '#1b211a90', 4, 2, 14, 5)
  line(pen, '#46362b', [[0, 1], [0, -28]], 4)
  line(pen, '#9f794d', [[-1, -1], [-1, -26]])
  poly(pen, '#8b6441', [[-15, -26], [7, -30], [15, -25], [8, -19], [-15, -16]], '#4e3c2a')
  line(pen, '#c79a5f', [[-13, -24], [7, -28], [12, -25]])
  line(pen, '#e4bf7b', [[-8, -21], [6, -24]])
}

function shrine(pen: Pen, wild: boolean) {
  oval(pen, '#1622198a', 6, 4, 28, 14)
  prism(pen, 0, 0, 24, 11, 5, ['#85816b', '#656856', '#4d5546'])
  prism(pen, 0, -6, 19, 9, 5, ['#a29a7a', '#76745d', '#4e5a4b'])
  prism(pen, 0, -9, 12, 6, 27, ['#85836c', '#6f715e', '#535e51'])
  prism(pen, 0, -36, 17, 7, 5, ['#a29876', '#7d795d', '#636854'])
  diamond(pen, wild ? '#c37755' : '#e8bf74', -5, -22, 3.5, 6, '#494d3b')
}

function dungeonWall(pen: Pen, map: MapId, variant: number) {
  const crypt = map !== 'hollow'
  if (crypt) {
    prism(pen, 0, 0, 30, 15, 24, ['#515c5d', '#3a4547', '#2e383c'])
    prism(pen, 0, -24, 31, 15, 5, ['#687373', '#536264', '#414d51'])
    line(pen, '#798485', [[-30, -29], [0, -43], [30, -29]])
    line(pen, '#1d292d', [[-30, -11], [0, 4], [30, -11], [30, -20]])
    line(pen, '#253235', [[-11, -16], [-11, -5]])
  } else {
    const top = 23 + 5 * variant
    prism(pen, 0, 0, 30, 15, top, ['#59554a', '#424035', '#34332d'])
    poly(pen, '#635b4d', [[-30, -top], [-13, -top - 13], [5, -top - 17], [22, -top - 7],
      [30, -top], [4, -top + 10], [-14, -top + 7]], '#38352e')
    line(pen, '#716958', [[-21, -top - 4], [-12, -top - 11], [5, -top - 15], [16, -top - 8]])
    line(pen, '#302e27', [[-16, -top + 12], [-9, -top + 15], [-6, -8]])
  }
}

function torch(pen: Pen, x = 0) {
  const glow = pen.createRadialGradient(x, -27, 2, x, -27, 29)
  glow.addColorStop(0, '#f9ae5b82')
  glow.addColorStop(1, '#f9ae5b00')
  oval(pen, glow, x, -27, 29, 29)
  oval(pen, '#1718159a', x + 3, 2, 8, 4)
  line(pen, '#27231e', [[x, 0], [x, -23]], 5)
  line(pen, '#9e7753', [[x - 1, -1], [x - 1, -22]])
  poly(pen, '#e57e44', [[x, -20], [x - 6, -26], [x - 5, -32], [x - 2, -30],
    [x + 2, -42], [x + 6, -30], [x + 5, -24]], '#943e2d')
  poly(pen, '#fbd18b', [[x, -22], [x - 3, -26], [x + 1, -35], [x + 4, -26]])
}

function gate(pen: Pen) {
  oval(pen, '#161813ac', 0, 1, 41, 14)
  prism(pen, 0, 3, 32, 12, 5, ['#81725d', '#5d5346', '#3f3c33'])
  poly(pen, '#494840', [[-30, 0], [-34, -26], [-29, -49], [-17, -65], [3, -73], [24, -61],
    [32, -43], [33, -20], [29, 2], [0, 8]], '#262a25')
  poly(pen, '#777262', [[-28, -5], [-27, -28], [-22, -47], [-13, -58], [2, -63], [19, -55], [27, -36],
    [25, -4], [15, -7], [15, -35], [10, -45], [1, -50], [-9, -45], [-15, -32], [-15, -5]], '#33362d')
  poly(pen, '#181d1a', [[-17, -4], [-16, -31], [-10, -45], [0, -51], [11, -46], [17, -35], [17, -5], [0, 4]])
  line(pen, '#ab9570', [[-23, -35], [-18, -48], [-11, -56], [1, -60], [17, -53]], 2)
  line(pen, '#393931', [[-30, -29], [-19, -25]])
  line(pen, '#393931', [[19, -27], [33, -31]])
  diamond(pen, '#c5a36b', 1, -57, 4, 4, '#403d33')
  torch(pen, -28)
  torch(pen, 28)
}

function stairs(pen: Pen, down: boolean) {
  oval(pen, '#191b17bf', 0, 1, 31, 14)
  const trim = ['#776e59', '#524b3e', '#393830']
  prism(pen, 0, 0, 27, 12, 6, trim)
  if (down) {
    diamond(pen, '#191c1c', 0, -6, 22, 9, '#8e8165')
    for (let i = 0; i < 3; i++) line(pen, '#968567', [[-16 + i * 4, -7 + i * 3], [16 - i * 4, -7 + i * 3]], 2)
    line(pen, '#c0a579', [[-20, -9], [-14, -15], [0, -20], [14, -15], [20, -9]], 2)
  } else {
    for (let i = 0; i < 3; i++) prism(pen, 0, -5 - i * 7, 23 - i * 4, 9 - i, 7, trim)
    line(pen, '#b49d72', [[-16, -26], [0, -32], [16, -26]], 2)
  }
  diamond(pen, '#dbac69', 0, down ? -16 : -30, 3, 2)
}

function stores(pen: Pen, gold: boolean) {
  const colors = gold ? ['#bd9051','#88653b','#60452d'] : ['#ab8154','#805837','#60422d']
  prism(pen, 0, 0, 24, 12, 19, colors)
  for (const x of [-15, 12]) line(pen, '#513a28', [[x,-19-Math.abs(x)/3],[x+9,-15],[x+9,4]], 3)
  line(pen, '#ceb087', [[-20,-16],[-3,4]], 2)
  if (gold) for (const [x,y] of [[-8,-21],[4,-21],[1,-24],[8,-19]]) oval(pen, '#edc364', x,y,5,2.6)
}

function grain(pen: Pen) {
  for (const [x,y] of [[-9,0],[8,4]]) {
    oval(pen, '#655033', x,y-8,11,12)
    oval(pen, '#bb995d', x-1,y-11,10,13)
    poly(pen, '#c3a36a', [[x-4,y-21],[x-7,y-29],[x+3,y-26],[x+6,y-28],[x+3,y-20]])
    line(pen, '#675037', [[x-5,y-21],[x+4,y-20]], 3)
    line(pen, '#dbbe80', [[x-6,y-14],[x-7,y-8]], 2)
  }
}

function tent(pen: Pen) {
  poly(pen, '#78553b', [[-29,4],[-12,-33],[14,-40],[32,-5],[7,8]], '#3e3428')
  poly(pen, '#ac8255', [[-12,-33],[14,-40],[32,-5],[7,8]], '#4d3d2a')
  poly(pen, '#332d25', [[-23,4],[-12,-21],[-4,6]])
  line(pen, '#d6bb83', [[-34,8],[-12,-34],[14,-41],[36,0]])
  line(pen, '#8f6947', [[0,-36],[18,3]], 1.8)
  line(pen, '#cfaa78', [[-8,-27],[5,1]], 1.5)
  for (const x of [-34,36]) line(pen, '#665443', [[x,5],[x+1,-2]], 2)
}

function campfire(pen: Pen) {
  const glow = pen.createRadialGradient(0,-8,2,0,-8,26)
  glow.addColorStop(0,'#ffbd4a9c')
  glow.addColorStop(1,'#ed963000')
  oval(pen, glow, 0,-8,26,26)
  oval(pen, '#332b25', 0,2,17,8)
  for (const [x,y] of [[-14,-2],[-8,4],[1,6],[11,4],[15,-1]]) oval(pen, '#807465', x,y,4,2.5)
  for (const x of [-9,9]) line(pen, '#82523a', [[x,5],[-x,-4]], 5)
  poly(pen, '#dc6432', [[-10,0],[-9,-14],[-3,-10],[0,-28],[6,-13],[9,-17],[10,0],[0,4]])
  poly(pen, '#ffcd69', [[-5,0],[-4,-9],[0,-6],[3,-16],[6,-1],[0,2]])
}

export function drawFeature(feature: Feature, variant: number, map: MapId) {
  const texture = canvas(108, 132)
  const pen = texture.getContext('2d')!
  pen.translate(54, 107)
  switch (feature) {
    case 'manor':
      house(pen,false)
      for (const x of [-26,24]) {
        prism(pen,x,-5,10,5,44,['#a8a099','#776d70','#514b58'])
        poly(pen,'#48374e',[[x-14,-49],[x-3,-81],[x+14,-49],[x,-43]],'#332937')
        diamond(pen,'#e4b279',x,-31,3,6)
      }
      poly(pen,'#211e29',[[-7,1],[-7,-16],[0,-23],[7,-16],[7,1]],'#ae9385')
      line(pen,'#675d43',[[-22,-4],[-17,-12],[-19,-18],[-13,-25],[-14,-30]],3)
      break
    case 'shelf':
      prism(pen,0,0,21,8,23,['#917353','#654839','#453640'])
      for (const side of [-1,1]) for (const y of [-14,-4]) {
        for (let i=1;i<=5;i++) {
          const x = side * i * 3.3, top = y - i * 1.2
          line(pen,['#aa6265','#64918d','#c3a477','#8680a2','#aea67f'][i-1],[[x,top],[x+side,top+6]],2.6)
        }
        line(pen,'#c49a62',[[0,y+8],[side*20,y+1]],1.6)
      }
      break
    case 'bramble':
      for (let i=-2;i<=2;i++) {
        const x=i*6
        oval(pen,'#515337',x,-4,8,5)
        line(pen,'#94815f',[[x,0],[x+4,-5],[x-1,-10],[x+2,-14]],2)
      }
      break
    case 'effigy':
      prism(pen,0,0,13,6,6,['#aba798','#79776c','#575a54'])
      poly(pen,'#9b9a88',[[-7,-7],[-5,-20],[-9,-22],[-6,-27],[1,-26],[5,-22],[9,-20],[6,-14],[7,-7]],'#52554e')
      line(pen,'#454a45',[[-5,-20],[0,-17],[-2,-13],[4,-10]])
      oval(pen,'#ada995',12,0,5,4)
      break
    case 'armor_stand':
      prism(pen,0,0,13,5,3,['#aa8b71','#655047','#494348'])
      line(pen,'#8a7761',[[0,-1],[0,-32]],3)
      poly(pen,'#82929c',[[-12,-29],[-5,-33],[5,-32],[12,-28],[9,-23],[6,-24],[5,-14],[0,-10],[-6,-14],[-7,-24],[-10,-23]],'#3c4652')
      diamond(pen,'#b9b2ac',0,-36,6,7,'#4a5060')
      break
    case 'banner':
      line(pen,'#b99372',[[0,0],[0,-40],[-9,-37],[9,-42]],2.8)
      poly(pen,'#833f55',[[-8,-36],[8,-40],[8,-19],[1,-12],[-8,-15]],'#bc9b69')
      diamond(pen,'#d6b778',0,-26,3,5)
      break
    case 'candle':
      for (const i of [-1,0,1]) {
        const x=i*5, y=-20+Math.abs(i)*5
        line(pen,'#b69260',[[0,-3],[0,-10],[x,-11],[x,y]],2)
        oval(pen,'#ffe5a4',x,y-2,2,4)
      }
      break
    case 'standard':
      dungeonWall(pen, map, variant)
      line(pen, '#513b2e', [[0,-28],[0,-66]], 4)
      line(pen, '#bf9859', [[-11,-61],[12,-61]], 3)
      poly(pen, '#813f36', [[-9,-60],[10,-60],[10,-38],[4,-42],[-1,-37],[-9,-39]], '#422b25')
      diamond(pen, '#d7af67', 0,-51,4,6)
      break
    case 'grain': grain(pen); break
    case 'crate': stores(pen, false); break
    case 'hoard': stores(pen, true); break
    case 'tent': tent(pen); break
    case 'campfire': campfire(pen); break
    case 'cedar': cedar(pen, variant); break
    case 'dead_tree': deadTree(pen, variant); break
    case 'fence': fence(pen); break
    case 'gravestone': gravestone(pen, variant); break
    case 'palisade': palisade(pen); break
    case 'fort_gate': fortGate(pen); break
    case 'barracks': barracks(pen); break
    case 'hideout': hideout(pen); break
    case 'wall':
      if (map === FIELD_MAP) wall(pen)
      else dungeonWall(pen, map, variant)
      break
    case 'house': house(pen, false); break
    case 'hall': house(pen, true); break
    case 'rock': rock(pen, variant); break
    case 'lantern': lantern(pen); break
    case 'marker': marker(pen); break
    case 'shrine': shrine(pen, variant > 0); break
    case 'torch': torch(pen); break
    case 'gate': gate(pen); break
    case 'stairsUp': stairs(pen, false); break
    case 'stairsDown': stairs(pen, true); break
  }
  return texture
}

export function drawMinimapBase(width: number, height: number, map: MapId) {
  const texture = canvas(width, height)
  const pen = texture.getContext('2d')!
  const { size, exits } = MAPS[map]
  pen.fillStyle = map === FIELD_MAP ? '#1d261e' : '#222823'
  pen.fillRect(0, 0, width, height)
  const dot = map === FIELD_MAP ? 1.6 : 2
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tile = getTile({ x, y }, map)!
      const p = minimapPoint({ x, y }, width, height, map)
      if (map === FIELD_MAP) {
        const zone = fieldZone({ x, y })
        const edge = !tile.safe && (
          fieldZone({ x: x + 1, y }) !== zone || fieldZone({ x, y: y + 1 }) !== zone
        )
        pen.fillStyle = tile.safe ? '#bfa96d'
          : tile.ground === 'water' ? '#3a6462'
          : tile.feature === 'palisade' || tile.feature === 'fort_gate' ? '#b37955'
          : tile.feature === 'fence' ? '#9e8452'
          : tile.ground === 'path' ? '#9c8a5c'
          : edge ? '#e2cfa0a8'
          : zone === 'farmland' ? (tile.ground === 'farmland' ? '#8c7742' : '#58693c')
          : zone === 'forest' ? (tile.feature === 'cedar' ? '#3f5a3e' : '#2d472e')
          : zone === 'deadlands' ? (tile.ground === 'mire' ? '#7a6258' : '#5d544a')
          : tile.ground === 'stone' ? '#7a6c5a' : '#63453c'
      } else if (map === 'manor') {
        pen.fillStyle = tile.feature ? '#33313c' : inWitchRoom({x,y}) ? '#be87b0' : sideSection(map,{x,y}).color
      } else if (map === 'hideout') {
        pen.fillStyle = (tile.feature === 'wall' || tile.feature === 'standard') ? '#242424' : tile.feature === 'campfire' ? '#ffcc72'
          : inChiefRoom({ x, y }) ? '#be7151' : hideoutSection({ x, y }).color
      } else {
        pen.fillStyle = tile.feature === 'wall' ? '#282b2a' : tile.feature === 'torch' ? '#93805e' : '#565951'
      }
      pen.fillRect(p.x - dot / 2, p.y - dot / 2, dot, dot)
    }
  }
  for (const exit of exits) {
    const p = minimapPoint(exit.at, width, height, map)
    diamond(pen, exit.feature === 'hideout' ? '#df9c55' : '#85c2bb', p.x, p.y, 3, 3, '#2c4a40')
  }
  return texture
}

export function minimapPoint(point: Point, width: number, height: number, map: MapId): Point {
  const { size } = MAPS[map]
  return { x: width / 2 + (point.x - point.y) * width / (size * 2 + 7),
    y: height / 2 + (point.x + point.y - size + 1) * height / (size * 2 + 10) }
}
