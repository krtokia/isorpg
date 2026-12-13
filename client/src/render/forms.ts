import { directionVector } from './geometry.js'
import { diamond, line, oval, poly } from './terrain.js'

type Pen = CanvasRenderingContext2D

// All figures share the player's foot origin. Face left or right with the camera projection.
function orient(p: Pen, dir: number) {
  const aim = directionVector(dir)
  p.scale(aim.x < 0 ? -1 : 1, 1)
  return aim.y >= -.25
}

export function skeleton(p: Pen, dir: number) {
  const front = orient(p, dir)
  const bone = '#e4d8b7', shade = '#aa9779'
  for (const x of [-6, 6]) {
    line(p, shade, [[x, -21], [x + 2, -12], [x - 2, -2], [x + 3, 0]], 4)
    oval(p, bone, x + 2, -12, 3, 2)
  }
  line(p, shade, [[0, -40], [1, -19]], 5)
  poly(p, '#4e6566', [[-10, -42], [9, -42], [10, -35], [0, -32], [-12, -36]], '#263b3b')
  for (const y of [-35, -31, -27]) line(p, bone, [[-8, y - 2], [0, y + 1], [8, y - 2]], 2)
  line(p, bone, [[9, -39], [14, -30], [19, -32]], 4)
  poly(p, '#b9cbd0', [[17, -30], [24, -52], [27, -57], [26, -47], [20, -30]], '#526368')
  line(p, shade, [[15, -32], [23, -30]], 3)
  poly(p, '#5e747a', [[-7, -35], [-17, -38], [-22, -31], [-20, -20], [-15, -17], [-7, -24]], '#273b3e')
  diamond(p, '#d3ac67', -15, -28, 3, 5)
  oval(p, bone, 1, -49, 10, 10)
  poly(p, shade, [[-4, -46], [9, -46], [7, -39], [0, -38], [-4, -41]])
  if (front) {
    oval(p, '#323938', 0, -48, 3, 2.7)
    oval(p, '#323938', 7, -48, 2.3, 2.5)
    line(p, bone, [[1, -42], [7, -42]], 2)
  }
}

export function wolf(p: Pen, dir: number) {
  const front = orient(p, dir)
  const fur = '#85929a', dark = '#44535d'
  poly(p, dark, [[-13, -22], [-22, -20], [-32, -29], [-28, -16], [-20, -12], [-12, -15]], '#313d46')
  for (const x of [-12, 10]) {
    poly(p, dark, [[x - 5, -19], [x + 3, -18], [x + 4, -10], [x, -3], [x + 5, 0], [x - 3, 0], [x - 5, -9]])
  }
  poly(p, fur, [[-20, -15], [-16, -26], [-5, -30], [8, -30], [15, -36], [21, -29], [17, -16], [9, -11], [-8, -13]], '#36444c')
  poly(p, '#b6c3be', [[3, -30], [12, -39], [21, -36], [20, -24], [13, -14], [10, -20], [6, -18]])
  poly(p, fur, [[10, -35], [10, -47], [17, -40], [23, -44], [24, -34], [31, -29], [26, -25], [16, -27]], '#34434d')
  poly(p, '#27343b', [[27, -31], [32, -30], [29, -27]])
  if (front) line(p, '#ffc773', [[18, -35], [23, -34]], 2)
}

export function guardian(p: Pen, dir: number) {
  const front = orient(p, dir)
  const rock = (x: number, y: number, w: number, h: number) => {
    poly(p, '#7f8781', [[x - w, y - h], [x - 3, y - h - 4], [x + w, y - h], [x + w, y - 4], [x + 3, y], [x - w, y - 3]], '#3b4642')
    poly(p, '#566762', [[x + 3, y - h + 4], [x + w, y - h], [x + w, y - 4], [x + 3, y]])
    line(p, '#b2b5a0', [[x - w+2, y - h], [x + 2, y - h + 3], [x + w-1, y - h]], 1)
  }
  for (const x of [-9, 9]) rock(x, -1, 7, 15)
  rock(0, -14, 14, 21)
  rock(-16, -21, 7, 20)
  rock(17, -21, 7, 20)
  rock(0, -33, 18, 14)
  diamond(p, '#9ad5c2', 2, -39, 4, 6, '#486e68')
  rock(2, -48, 9, 12)
  if (front) line(p, '#bdf6d9', [[-2, -54], [7, -55]], 2)
}

export function archer(p: Pen, dir: number) {
  const front = orient(p, dir)
  poly(p, '#554c65', [[-9, -39], [6, -41], [12, -14], [6, -4], [-3, -9], [-16, -4]], '#30313b')
  for (const x of [-4, 5]) line(p, '#756c67', [[x, -20], [x + 2, -12], [x - 1, -2], [x + 3, -1]], 4)
  poly(p, '#416a64', [[-9, -38], [6, -40], [10, -30], [6, -17], [-7, -15], [-11, -25]], '#2e4140')
  line(p, '#bc9a66', [[-8, -37], [6, -21]], 3)
  poly(p, '#56576a', [[-11, -40], [-9, -51], [1, -60], [10, -52], [12, -43], [4, -37]], '#333544')
  if (front) {
    poly(p, '#282e36', [[-3, -46], [8, -49], [11, -43], [4, -40]])
    line(p, '#cce8c9', [[2, -45], [7, -46]])
  }
  line(p, '#af9474', [[5, -34], [10, -29], [18, -32]], 4)
  line(p, '#c9a568', [[14, -50], [21, -43], [24, -33], [23, -24], [15, -13]], 2.6)
  line(p, '#d9d6b2', [[14, -50], [12, -31], [15, -13]])
  line(p, '#c7cfc0', [[9, -31], [29, -33]], 1.4)
  poly(p, '#dce8dc', [[26, -35], [32, -33], [27, -31]])
}

export function fireMage(p: Pen, dir: number) {
  const front = orient(p, dir)
  poly(p, '#87453c', [[-9, -41], [7, -40], [10, -23], [15, -3], [3, 0], [-15, -3], [-11, -23]], '#472b30')
  poly(p, '#be7049', [[-2, -39], [5, -39], [3, -25], [8, -3], [-1, -6], [-4, -20]], '#77413a')
  line(p, '#edb46c', [[-12, -5], [1, -3], [13, -5]], 2)
  poly(p, '#a85943', [[-13, -43], [-9, -54], [-1, -66], [4, -53], [10, -48], [11, -40], [2, -36]], '#553033')
  if (front) {
    poly(p, '#4e3235', [[-5, -46], [8, -48], [7, -40], [0, -38]])
    line(p, '#ffc982', [[2, -44], [7, -45]], 2)
  }
  line(p, '#aa805d', [[15, -2], [19, -44]], 3)
  poly(p, '#ff9554', [[14, -43], [12, -50], [17, -56], [18, -65], [24, -56], [22, -51], [25, -49], [20, -41]], '#be6435')
  poly(p, '#ffe3a4', [[16, -47], [19, -56], [22, -49], [19, -44]])
  line(p, '#bf825c', [[7, -34], [11, -28], [17, -31]], 5)
}
