import type { MonsterKind } from '../../../shared/src/content.js'
import { directionVector } from './geometry.js'
import { canvas, diamond, line, oval, poly } from './terrain.js'

type Pen = CanvasRenderingContext2D
export type Icon = 'gold' | 'potion' | 'blade' | 'greatblade'

function sword(pen: Pen, x: number, y: number, angle: number, large: boolean) {
  const tip = large ? -36 : -22
  const width = large ? 4 : 2.5
  pen.save()
  pen.translate(x, y)
  pen.rotate(angle)
  poly(pen, large ? '#848183' : '#dbd4ad', [[-width, -3], [-width, tip + 6], [0, tip],
    [width, tip + 6], [width, -3]], '#232826')
  line(pen, large ? '#b4a09b' : '#ffebc1', [[0, tip + 3], [0, -4]])
  line(pen, '#302722', [[0, -4], [0, 4]], 4)
  line(pen, large ? '#ad6353' : '#ce9b55', [[-5, -3], [5, -3]], 2.4)
  oval(pen, '#ab7a50', 0, 5, 1.6, 1.7)
  pen.restore()
}

function traveler(pen: Pen, direction: number, other: boolean) {
  const aim = directionVector(direction)
  const lean = aim.x * 5
  const back = aim.y < -.25
  const cloth = other ? '#81658c' : '#4c8e8d'
  const hem = other ? '#513b61' : '#2f5b62'
  const edge = other ? '#a18aab' : '#79b4a2'
  const cape = other ? '#4b3750' : '#3c433d'
  const brass = '#d7a970'
  oval(pen, '#1a231b94', 1, 1, 20, 8)
  poly(pen, cape, [[-7, -38], [11, -35], [14, -7], [4, 0], [-12, -8]], '#222b28')
  for (const side of [-1, 1]) {
    const foot = side * 5
    poly(pen, '#544838', [[foot - 3, -16], [foot + 4, -15], [foot + 3, -4], [foot + 5, 0],
      [foot - 4, 0]], '#27281f')
    line(pen, '#ad885e', [[foot - 2, -4], [foot + 2, -4]])
  }
  poly(pen, cloth, [[-9, -39], [8, -39], [11, -24], [9, -11], [0, -8], [-10, -13], [-12, -24]], '#26322b')
  poly(pen, hem, [[-10, -22], [10, -21], [9, -11], [0, -8], [-10, -13]])
  line(pen, edge, [[-9, -34], [-7, -26], [-2, -24]], 2)
  line(pen, '#503b2c', [[-9, -19], [0, -17], [9, -20]], 3)
  diamond(pen, brass, 0, -17, 2.5, 2.5)
  for (const side of [-1, 1]) {
    const hand = side * 12
    poly(pen, side < 0 ? '#a99b7f' : '#716c5a', [[hand - 4, -34], [hand + 3, -36], [hand + 4, -29],
      [hand + 2, -22], [hand - 2, -19], [hand - 5, -24]], '#30362c')
    line(pen, '#c5af83', [[hand - 3, -33], [hand + 2, -34]])
  }
  sword(pen, 13, -19, .86 + aim.x * .28, false)
  oval(pen, '#272e28', lean, -44, 11, 12)
  poly(pen, back ? '#817763' : '#c3aa83', [[lean - 9, -46], [lean - 6, -53], [lean + 5, -55], [lean + 9, -49],
    [lean + 9, -41], [lean + 3, -35], [lean - 6, -38]], '#423b2f')
  poly(pen, '#8a806a', [[lean - 8, -48], [lean - 6, -54], [lean + 4, -56], [lean + 8, -50],
    [lean + 1, -46], [lean - 8, -44]])
  line(pen, '#dec297', [[lean - 7, -50], [lean - 3, -54], [lean + 4, -55]])
  line(pen, '#493829', [[lean - 8, -43], [lean + 8, -46]], 2.5)
  if (!back) line(pen, '#201f1a', [[lean + aim.x * 3 - 4, -43], [lean + aim.x * 3 + 3, -44]], 1.5)
  diamond(pen, '#e7b472', lean, -49, 2, 3)
}

function mossling(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const eye = aim.x * 5
  oval(pen, '#1d2b1ca0', 0, 0, 20, 8)
  poly(pen, '#445e40', [[-18, -5], [-18, -17], [-10, -25], [8, -25], [17, -16], [19, -4],
    [11, 2], [-8, 3]], '#2b3c2b')
  poly(pen, '#637a46', [[-18, -14], [-11, -23], [-6, -30], [0, -26], [5, -30], [14, -22],
    [18, -15], [11, -11], [0, -14], [-10, -10]], '#31452d')
  line(pen, '#9eaa63', [[-13, -19], [-6, -25], [0, -21], [5, -26], [11, -22]], 1.3)
  poly(pen, '#526947', [[0, -14], [11, -11], [17, -15], [18, -4], [11, 2], [2, 3]])
  if (aim.y >= -.25) {
    oval(pen, '#1c2921', eye - 5, -10, 3.3, 2.8)
    oval(pen, '#1c2921', eye + 4, -10.5, 3.3, 2.8)
    oval(pen, '#dcac62', eye - 5, -10, 1.2, 1.1)
    oval(pen, '#dcac62', eye + 4, -10.5, 1.2, 1.1)
  }
  line(pen, '#2b392a', [[-11, -6], [-10, 1]])
  line(pen, '#99a466', [[-16, -10], [-16, -4]])
}

function thornback(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const lean = aim.x * 6
  oval(pen, '#202319af', 2, 1, 24, 10)
  for (const side of [-1, 1]) {
    const x = side * 10
    poly(pen, '#513f30', [[x - 5, -19], [x + 5, -21], [x + 7, -3], [x + 4, 1], [x - 5, 0]], '#302e25')
  }
  poly(pen, '#81563f', [[-21, -29], [-13, -42], [14, -42], [20, -28], [17, -13], [5, -7],
    [-12, -10], [-21, -19]], '#382e26')
  poly(pen, '#a17851', [[-17, -30], [-12, -41], [5, -44], [14, -38], [15, -28], [6, -20], [-9, -22]], '#4b3930')
  poly(pen, '#5e4735', [[-20, -23], [-11, -13], [4, -10], [17, -22], [16, -12], [5, -7], [-12, -10], [-20, -18]])
  for (const [x, y] of [[-13, -39], [-4, -45], [7, -45], [15, -39]]) {
    poly(pen, '#9a8e65', [[x - 5, y + 5], [x, y - 8], [x + 5, y + 5]], '#4e4938')
  }
  poly(pen, '#ad835c', [[lean - 11, -30], [lean - 7, -39], [lean + 7, -38],
    [lean + 13, -29], [lean + 9, -16], [lean - 7, -16]], '#48382d')
  poly(pen, '#614535', [[lean - 8, -22], [lean + 7, -24], [lean + 9, -18], [lean + 5, -13], [lean - 7, -14]])
  if (aim.y >= -.25) {
    for (const side of [-1, 1]) {
      const x = lean + side * 8
      poly(pen, '#d5bd89', [[x - 2, -16], [x + 2, -15], [x + side * 5, -25]], '#74654c')
      line(pen, '#e19d5b', [[lean + side * 3, -28], [lean + side * 6, -29]], 1.6)
    }
  }
}

function knight(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const lean = aim.x * 7
  oval(pen, '#15191ac0', 1, 2, 31, 12)
  poly(pen, '#382b30', [[-18, -48], [16, -50], [25, -5], [6, 1], [-25, -2]], '#231f24')
  for (const side of [-1, 1]) {
    const x = side * 8
    poly(pen, '#292e31', [[x - 6, -26], [x + 5, -25], [x + 6, -6], [x + 8, -1], [x - 7, 1]], '#1a2021')
    line(pen, '#626167', [[x - 5, -13], [x + 4, -14]])
  }
  poly(pen, '#363a3d', [[-12, -52], [12, -52], [17, -39], [12, -17], [0, -12], [-12, -17],
    [-17, -39]], '#181e20')
  poly(pen, '#515257', [[-10, -47], [11, -48], [13, -37], [0, -30], [-12, -38]])
  line(pen, '#776b6b', [[-9, -42], [0, -37], [10, -44]])
  diamond(pen, '#865149', 0, -35, 3, 4, '#262322')
  for (const side of [-1, 1]) {
    const x = side * 18
    poly(pen, '#303638', [[x - 7, -46], [x - 5, -54], [x + 5, -55], [x + 8, -46],
      [x + 6, -33], [x - 2, -27], [x - 7, -35]], '#192122')
    line(pen, '#777378', [[x - 5, -47], [x, -51], [x + 6, -49]], 2)
    line(pen, '#515257', [[x - 5, -37], [x + 6, -39]])
  }
  sword(pen, 20, -25, .82 + aim.x * .22, true)
  poly(pen, '#292e32', [[lean - 12, -57], [lean - 11, -70], [lean - 6, -75],
    [lean + 7, -75], [lean + 13, -67], [lean + 12, -53], [lean + 3, -47], [lean - 7, -50]], '#191e20')
  poly(pen, '#505359', [[lean - 11, -64], [lean - 8, -72], [lean + 5, -74], [lean + 10, -68],
    [lean + 1, -63], [lean - 9, -60]])
  line(pen, '#8a7f81', [[lean - 9, -70], [lean - 5, -73], [lean + 5, -74]])
  line(pen, '#101417', [[lean - 10, -59], [lean + 10, -62]], 3)
  if (aim.y >= -.25) {
    oval(pen, '#f16954', lean - 4, -59.5, 1.5, 1.4)
    oval(pen, '#fa735c', lean + 4, -60.5, 1.5, 1.4)
  }
}

export function drawActor(kind: MonsterKind | 'self' | 'other', direction: number) {
  const texture = canvas(82, 94)
  const pen = texture.getContext('2d')!
  pen.translate(40, 80)
  switch (kind) {
    case 'self': traveler(pen, direction, false); break
    case 'other': traveler(pen, direction, true); break
    case 'mossling': mossling(pen, direction); break
    case 'thornback': thornback(pen, direction); break
    case 'cinderKnight': knight(pen, direction); break
  }
  return texture
}

export function drawIcon(target: HTMLCanvasElement, icon: Icon) {
  const pen = target.getContext('2d')!
  pen.clearRect(0, 0, target.width, target.height)
  pen.save()
  pen.translate(target.width / 2, target.height / 2)
  pen.scale(target.width / 32, target.height / 32)
  if (icon === 'gold') {
    oval(pen, '#302a1b', 0, 7, 10, 4)
    oval(pen, '#b57132', -2, 1, 8, 6)
    oval(pen, '#e1a74f', -2, -1, 8, 6)
    oval(pen, '#f5ce72', -2, -2, 6, 3.5)
    oval(pen, '#b36c32', 5, 5, 6.5, 4.5)
    oval(pen, '#edb559', 5, 3, 6.5, 4.5)
    line(pen, '#ffda8c', [[1, 2], [4, 0], [9, 2]], 1.2)
  } else if (icon === 'potion') {
    poly(pen, '#5e352f', [[-4, -9], [4, -9], [4, -4], [8, 1], [7, 9], [4, 12], [-4, 12],
      [-7, 9], [-8, 1], [-4, -4]], '#212c29')
    poly(pen, '#c57755', [[-6, 1], [0, 3], [6, 1], [7, 5], [5, 10], [-4, 10], [-6, 8]])
    line(pen, '#f1bb94', [[-4, 0], [-5, 4], [-4, 7]], 1.4)
    line(pen, '#c99f67', [[-4, -10], [4, -10]], 3.5)
    line(pen, '#b6a37a', [[-5, -7], [5, -7]], 1.2)
  } else {
    const large = icon === 'greatblade'
    pen.scale(large ? .72 : .93, large ? .72 : .93)
    sword(pen, large ? -9 : -7, large ? 10 : 7, .83, large)
  }
  pen.restore()
}
