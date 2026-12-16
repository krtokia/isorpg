import { BOSS_GEAR, isTrophy } from '../../../shared/src/boss-gear.js'
import { dungeonFloor } from '../../../shared/src/floors.js'
import type { MapId } from '../../../shared/src/map.js'
import { drawBoss } from './bosses.js'
import type { DrawnBoss } from './bosses.js'
import type { MorphId } from '../../../shared/src/morph.js'
import { archer, fireMage, guardian, skeleton, wolf } from './forms.js'
import { isSkill, SKILLS } from '../../../shared/src/skills.js'
import type { SkillId } from '../../../shared/src/skills.js'
import { ITEM_IDS, ITEMS, isDungeonBoss, isFieldBoss, MONSTERS } from '../../../shared/src/content.js'
import type { ItemId, MonsterKind } from '../../../shared/src/content.js'
import type { PlayerView } from '../../../shared/src/protocol.js'
import { directionVector } from './geometry.js'
import { canvas, diamond, line, oval, poly } from './terrain.js'

type Pen = CanvasRenderingContext2D
export type Icon = keyof typeof BOSS_GEAR | SkillId | 'gold' | (typeof ITEMS)[keyof typeof ITEMS]['icon']
export function itemIcon(item: ItemId): Icon {
  return isTrophy(item) ? item : ITEMS[item].icon
}
export const ICONS = new Set<Icon>(['gold', ...ITEM_IDS.map(itemIcon)])
export const ACTOR_ORIGIN = { x: 40 / 112, y: 80 / 94 }
type Outfit = Pick<PlayerView, 'job' | 'weapon' | 'armored' | 'manorPieces' | 'glow' | 'trophySlots'> & {
  shield?: boolean; orb?: boolean; reflectShield?: boolean; morph?: MorphId | null; helm?: PlayerView['helm']
}

function sword(pen: Pen, x: number, y: number, angle: number, large: boolean, glow = 0, short = false) {
  const tip = large ? -36 : short ? -15 : -22
  const width = large ? 4 : 2.5
  pen.save()
  pen.translate(x, y)
  pen.rotate(angle)
  if (glow) {
    pen.shadowColor = glow === 2 ? '#ffb077' : '#91ebde'
    pen.shadowBlur = glow === 2 ? 12 : 6
  }
  poly(pen, glow ? glow === 2 ? '#ffba85' : '#a7dac7' : large ? '#848183' : '#dbd4ad',
    [[-width, -3], [-width, tip + 6], [0, tip],
    [width, tip + 6], [width, -3]], '#232826')
  pen.shadowBlur = 0
  line(pen, large && !glow ? '#b4a09b' : '#ffebc1', [[0, tip + 3], [0, -4]])
  line(pen, '#302722', [[0, -4], [0, 4]], 4)
  line(pen, large ? '#ad6353' : '#ce9b55', [[-5, -3], [5, -3]], 2.4)
  oval(pen, '#ab7a50', 0, 5, 1.6, 1.7)
  pen.restore()
}

const blades = {
  mithril: { tip: -18, width: 3, color: '#b9e2de', edge: '#f0fff5', guard: 4 },
  abyss: { tip: -21, width: 3.8, color: '#58546f', edge: '#c496dc', guard: 4 },
  gladius: { tip: -25, width: 3.8, color: '#c7c6ac', edge: '#fff0bc', guard: 5 },
  damascus: { tip: -29, width: 3.6, color: '#9db3bd', edge: '#e5eef0', guard: 6 },
  zweihander: { tip: -37, width: 4.2, color: '#879499', edge: '#d8e2dd', guard: 8 },
} as const
type Blade = keyof typeof blades
function isBlade(icon: string): icon is Blade { return Object.hasOwn(blades, icon) }

function forgedBlade(pen: Pen, kind: Blade, x: number, y: number, angle: number, glow: number) {
  const { tip, width, color, edge, guard } = blades[kind]
  pen.save()
  pen.translate(x, y)
  pen.rotate(angle)
  if (glow) { pen.shadowColor = glow >= 2 ? '#ffb077' : '#91ebde'; pen.shadowBlur = 7 }
  const bend = kind === 'abyss' ? 4 : 0
  poly(pen, color, [[-width,-4],[-width,tip*.72],[bend,tip],[width+bend,tip*.75],[width,-4]], '#384344')
  line(pen, edge, [[bend,tip+2],[0,tip*.68],[0,-5]])
  if (kind === 'damascus') {
    for (const y of [-8,-13,-18,-23]) line(pen, edge, [[-2.5,y],[0,y-1],[2.5,y-4]], .8)
  }
  if (kind === 'zweihander') line(pen, '#ccd8c9', [[-5,-13],[0,-10],[5,-13]], 2)
  line(pen, '#77513a', [[0,-3],[0,6]], 3.6)
  line(pen, '#cfac6c', [[-guard,-5],[0,-3],[guard,-5]], 2)
  diamond(pen, edge, 0,6,2.4,2.4)
  pen.restore()
}

function shadowCaster(pen: Pen, direction: number) {
  const lean = directionVector(direction).x * 4
  oval(pen, '#242031', 0,0,17,6)
  poly(pen, '#403447', [[-7,-41],[8,-42],[13,-20],[17,-1],[4,-5],[-3,0],[-15,-2],[-9,-22]], '#272633')
  poly(pen, '#716080', [[-7,-39],[2,-32],[8,-39],[6,-24],[1,-12],[-2,-25]], '#4f455b')
  line(pen, '#97879d', [[-12,-4],[-4,-8],[2,-5],[8,-8],[14,-4]], 1.5)
  poly(pen, '#5a4b62', [[lean-11,-42],[lean-9,-53],[lean-2,-63],[lean+7,-55],[lean+11,-44],[lean+2,-37]], '#302a39')
  poly(pen, '#2e273a', [[lean-7,-47],[lean+3,-53],[lean+8,-44],[lean+1,-40]])
  line(pen, '#eeceff', [[lean-4,-46],[lean-1,-45]], 1.6)
  line(pen, '#eeceff', [[lean+2,-45],[lean+5,-47]], 1.6)
  line(pen, '#8d7587', [[13,0],[17,-41],[14,-49]], 3)
  diamond(pen, '#d3a8e8', 15,-49,4,7,'#514859')
  line(pen, '#9a8299', [[6,-34],[11,-25],[16,-30]], 4)
}

function poleWeapon(pen: Pen, kind: 'mace' | 'axe' | 'rapier', x: number, y: number, angle: number, glow = 0) {
  pen.save()
  pen.translate(x, y)
  pen.rotate(angle)
  if (glow) { pen.shadowColor = glow === 2 ? '#ffb077' : '#91ebde'; pen.shadowBlur = 6 }
  line(pen, '#50392f', [[0, 6], [0, -25]], 4)
  line(pen, '#d0ad75', [[-1, 5], [-1, -23]], 1.5)
  if (kind === 'axe') {
    poly(pen, '#b9d1d2', [[-4,-28],[2,-26],[10,-31],[14,-24],[14,-16],[7,-18],[2,-22],[-4,-21]], '#465858')
    line(pen, '#f3f5db', [[10,-30],[13,-24],[13,-18]], 2)
  } else if (kind === 'mace') {
    for (let i = 0; i < 8; i++) {
      pen.save()
      pen.translate(0, -24)
      pen.rotate(i * Math.PI / 4)
      poly(pen, '#ced2bf', [[-2,-5],[0,-12],[2,-5]], '#4f565a')
      pen.restore()
    }
    oval(pen, '#707981', 0,-24,7,7)
    oval(pen, '#cfcebd', -2,-27,2.5,2)
  } else {
    poly(pen, '#d1e2de', [[-1.6,-4],[0,-36],[1.6,-4]], '#5f797b')
    line(pen, '#e5b86f', [[-5,-5],[5,-5],[6,-1],[2,3]], 2)
  }
  pen.restore()
}

function poisonToad(pen: Pen, direction: number) {
  const face = directionVector(direction).x * 4
  oval(pen, '#202a22', 0,0,20,7)
  for (const side of [-1, 1]) {
    oval(pen, '#72834c', side*13,-6,9,6)
    line(pen, '#aabb66', [[side*12,-5],[side*19,-1],[side*23,0]], 3)
  }
  oval(pen, '#586e43', 0,-12,17,12)
  oval(pen, '#a2aa59', face,-13,14,8)
  for (const side of [-1, 1]) {
    oval(pen, '#91a860', face+side*8,-22,5,5)
    oval(pen, '#eac461', face+side*8,-22,3,3)
    line(pen, '#242c25', [[face+side*8,-24],[face+side*8,-20]], 2)
  }
  line(pen, '#465034', [[face-10,-13],[face,-10],[face+10,-13]], 2)
}

function traveler(pen: Pen, direction: number, kind: 'self' | 'other' | 'merchant', outfit?: Outfit) {
  const aim = directionVector(direction)
  const lean = aim.x * 5
  const back = aim.y < -.25
  const other = kind === 'other'
  const merchant = kind === 'merchant'
  const weaver = outfit?.job === 'weaver'
  const cloth = weaver ? '#627da1' : merchant ? '#b5844d' : other ? '#81658c' : '#4c8e8d'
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
  if (outfit?.armored) {
    poly(pen, '#918469', [[-8, -36], [8, -36], [10, -25], [0, -21], [-10, -25]], '#463d32')
    line(pen, '#baa787', [[-7, -32], [0, -29], [7, -32]])
  }
  for (const side of [-1, 1]) {
    const hand = side * 12
    poly(pen, side < 0 ? '#a99b7f' : '#716c5a', [[hand - 4, -34], [hand + 3, -36], [hand + 4, -29],
      [hand + 2, -22], [hand - 2, -19], [hand - 5, -24]], '#30362c')
    line(pen, '#c5af83', [[hand - 3, -33], [hand + 2, -34]])
  }
  if (outfit?.shield) {
    pen.save()
    pen.translate(-13, -22)
    if (outfit.orb) drawIconBody(pen, 'orb')
    else if (outfit.reflectShield) reflectShieldArt(pen)
    else shield(pen)
    pen.restore()
  }
  if (outfit?.weapon === 'manor_blade' || outfit?.weapon === 'manor_greatblade') {
    const large = outfit.weapon === 'manor_greatblade'
    sword(pen,13,-19,.8 + aim.x*.28,large,outfit.glow)
    line(pen,'#d5af6f',[[10,-24],[13,-21],[20,-20],[19,-25]],2)
    diamond(pen,'#c26087',14,-21,3,4)
  } else if (outfit?.weapon === 'manor_staff') {
    line(pen,'#aa917a',[[11,-4],[17,-44]],3)
    diamond(pen,'#c495e7',17,-45,5,8,'#f0daaa')
  } else if (outfit?.weapon === 'staff') {
    line(pen, '#967451', [[12, -4], [17, -43]], 3)
    diamond(pen, outfit?.glow ? '#ffe5a5' : '#9be9df', 17, -44, 4, 6)
  } else if (outfit?.weapon && isBlade(outfit.weapon)) {
    forgedBlade(pen, outfit.weapon, 13, -19, .86 + aim.x * .28, outfit.glow)
  } else if (outfit?.weapon === 'mace' || outfit?.weapon === 'axe' || outfit?.weapon === 'rapier') {
    poleWeapon(pen, outfit.weapon, 13, -19, .8 + aim.x * .28, outfit.glow)
  } else if (outfit?.weapon) sword(pen, 13, -19, .86 + aim.x * .28, outfit.weapon === 'greatblade', outfit.glow, outfit.weapon === 'dagger')
  if (merchant) {
    poly(pen, '#784b32', [[10, -26], [20, -26], [22, -14], [18, -10], [10, -11]], '#372c22')
    line(pen, '#dab47c', [[11, -23], [20, -23]], 2)
  }
  oval(pen, '#272e28', lean, -44, 11, 12)
  poly(pen, back ? '#817763' : '#c3aa83', [[lean - 9, -46], [lean - 6, -53], [lean + 5, -55], [lean + 9, -49],
    [lean + 9, -41], [lean + 3, -35], [lean - 6, -38]], '#423b2f')
  poly(pen, '#8a806a', [[lean - 8, -48], [lean - 6, -54], [lean + 4, -56], [lean + 8, -50],
    [lean + 1, -46], [lean - 8, -44]])
  line(pen, '#dec297', [[lean - 7, -50], [lean - 3, -54], [lean + 4, -55]])
  line(pen, '#493829', [[lean - 8, -43], [lean + 8, -46]], 2.5)
  if (!back) line(pen, '#201f1a', [[lean + aim.x * 3 - 4, -43], [lean + aim.x * 3 + 3, -44]], 1.5)
  diamond(pen, '#e7b472', lean, -49, 2, 3)
  if (outfit?.helm === 'hood') {
    poly(pen, '#667e9f', [[lean - 11, -43], [lean - 10, -54], [lean - 3, -61], [lean + 5, -58],
      [lean + 11, -50], [lean + 10, -38], [lean + 6, -45], [lean + 3, -50], [lean - 5, -48],
      [lean - 9, -38]], '#354055')
  } else if (outfit?.helm === 'manaHelm') {
    poly(pen, '#4c6fa8', [[lean - 11, -46], [lean - 10, -56], [lean - 3, -62], [lean + 5, -60],
      [lean + 11, -52], [lean + 10, -45], [lean + 4, -47], [lean - 9, -44]], '#263859')
    line(pen, '#f2ca77', [[lean - 10, -48], [lean, -51], [lean + 10, -49]], 2)
    diamond(pen, '#92eaff', lean, -57, 3.2, 5, '#e8c474')
  } else if (outfit?.helm) {
    poly(pen, '#788481', [[lean - 11, -47], [lean - 9, -56], [lean - 2, -60], [lean + 6, -58],
      [lean + 11, -51], [lean + 9, -45], [lean + 4, -47], [lean - 9, -44]], '#35413d')
    line(pen, '#d0ba8c', [[lean - 10, -47], [lean, -50], [lean + 9, -50]], 2)
  }
  if (outfit?.helm === 'manor_helm') {
    poly(pen,'#aa7190',[[lean-9,-50],[lean-5,-60],[lean,-58],[lean+4,-63],[lean+8,-51]],'#d7b490')
  }
  const pieces = outfit?.manorPieces ?? ''
  if (pieces.includes('armor')) {
    poly(pen,'#685365',[[-9,-34],[1,-37],[9,-34],[8,-24],[0,-20],[-9,-25]],'#d0b48b')
    diamond(pen,'#de9aa6',0,-29,4,5)
  }
  for (const side of [-1,1]) {
    if (pieces.includes('gloves')) diamond(pen,'#ad7889',side*12,-24,4,5,'#e1c697')
    if (pieces.includes('greaves')) diamond(pen,'#85667e',side*5,-12,3.5,5,'#c3a994')
    if (pieces.includes('boots')) line(pen,'#ceadb1',[[side*5-3,-4],[side*5+3,-4],[side*5+4,0]],2)
  }
  if (outfit?.trophySlots?.armor) {
    line(pen, '#f7c967', [[-10,-34],[0,-28],[10,-34]], 2)
    diamond(pen, '#fff2b3', 0,-25,3,4,'#966637')
  }
  if (outfit?.trophySlots?.weapon) {
    pen.shadowColor = '#ffce65'
    pen.shadowBlur = 8
    if (outfit.weapon === 'staff') diamond(pen, '#ffe79b', 17,-44,5,7)
    else sword(pen, 13,-19,.86 + aim.x * .28, outfit.weapon === 'greatblade', 2)
    pen.shadowBlur = 0
  }
  if (outfit?.trophySlots?.helm) {
    line(pen, '#f4c66c', [[lean-10,-51],[lean-8,-58],[lean-3,-54],[lean,-62],[lean+4,-55],[lean+9,-58],[lean+9,-52]],2)
  }
  if (merchant) {
    oval(pen, '#534331', lean, -49, 17, 4)
    poly(pen, '#c39e62', [[lean - 14, -51], [lean - 6, -61], [lean + 5, -63], [lean + 14, -52],
      [lean + 5, -49]], '#5b4730')
    line(pen, '#efd49b', [[lean - 13, -51], [lean + 3, -51], [lean + 12, -53]])
  }
}

function shield(pen: Pen) {
  poly(pen, '#586966', [[-10,-9],[0,-12],[10,-9],[9,2],[5,9],[0,13],[-6,8],[-9,2]], '#dbc38b')
  poly(pen, '#384a4a', [[0,-9],[8,-7],[7,2],[0,10]])
  diamond(pen, '#e0bc78', 0, -1, 3, 4, '#443d33')
}

function reflectShieldArt(pen: Pen) {
  poly(pen, '#c6d9df', [[-10,-10],[0,-13],[10,-10],[10,2],[5,10],[0,14],[-6,9],[-10,2]], '#f0ca78')
  poly(pen, '#82a7b8', [[0,-10],[8,-8],[8,2],[0,11]])
  line(pen, '#ffffff', [[-6,-6],[5,4]], 2)
  diamond(pen, '#9df3ff', 0, -1, 3.5, 5, '#e5b961')
}

function scarecrow(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const face = aim.x * 3
  oval(pen, '#19221690', 0, 1, 17, 6)
  line(pen, '#594129', [[0, 2], [0, -45]], 5)
  line(pen, '#8d6a43', [[-1, 0], [-1, -42]], 1.5)
  line(pen, '#6c4f32', [[-22, -31], [22, -31]], 4)
  for (const s of [-1, 1]) {
    line(pen, '#d8b464', [[s * 17, -33], [s * 26, -29]], 2)
    line(pen, '#c9a354', [[s * 17, -29], [s * 25, -24]], 2)
  }
  poly(pen, '#8f6b47', [[-12, -36], [12, -36], [14, -14], [6, -18], [0, -12], [-7, -18], [-13, -13]], '#3b2b1d')
  line(pen, '#553f29', [[-11, -24], [11, -24]], 2.5)
  oval(pen, '#c8a56c', face, -44, 8, 9)
  if (aim.y >= -.25) {
    line(pen, '#36271a', [[face - 4, -45], [face - 1, -44]], 2)
    line(pen, '#36271a', [[face + 2, -44], [face + 5, -45]], 2)
    line(pen, '#36271a', [[face - 4, -39], [face, -40], [face + 4, -39]], 1.5)
  }
  oval(pen, '#7b5b34', face, -51, 15, 4)
  poly(pen, '#b68c4c', [[face - 9, -51], [face - 3, -63], [face + 7, -59], [face + 10, -51]], '#47341d')
}

function goblinSlinger(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const side = aim.x < 0 ? -1 : 1
  oval(pen, '#19221888', 0, 1, 15, 5)
  pen.save()
  pen.scale(side, 1)
  for (const x of [-5, 5]) line(pen, '#4f6e3f', [[x, -16], [x + 1, -7], [x - 1, 0]], 4)
  poly(pen, '#6e5237', [[-9, -29], [8, -29], [10, -14], [0, -10], [-10, -14]], '#302318')
  poly(pen, '#62894a', [[-14, -36], [-6, -38], [-5, -32]], '#2c3d23')
  poly(pen, '#62894a', [[14, -36], [6, -38], [5, -32]], '#2c3d23')
  oval(pen, '#6c9652', 1, -36, 8, 7)
  if (aim.y >= -.25) {
    oval(pen, '#f2c85b', -1, -36, 1.8, 1.5)
    oval(pen, '#f2c85b', 5, -36, 1.8, 1.5)
  }
  line(pen, '#6c9652', [[7, -26], [15, -34]], 3.5)
  line(pen, '#b88f5a', [[15, -34], [22, -46], [26, -39], [15, -34]], 1.5)
  oval(pen, '#9c9b92', 24, -43, 3.8, 3.2)
  pen.restore()
}

function zombieArt(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const side = aim.x < 0 ? -1 : 1
  oval(pen, '#1a1f1990', 0, 1, 17, 6)
  pen.save()
  pen.scale(side, 1)
  for (const x of [-5, 5]) line(pen, '#4f5a4b', [[x, -21], [x + 2, -10], [x - 1, 0]], 4.5)
  poly(pen, '#4c4b41', [[-10, -39], [7, -40], [11, -18], [2, -13], [-11, -18]], '#262923')
  poly(pen, '#6a7962', [[-6, -36], [4, -36], [3, -27], [-5, -28]])
  line(pen, '#6e8065', [[5, -35], [16, -33], [22, -29]], 4)
  line(pen, '#596a52', [[1, -33], [13, -29], [19, -24]], 3.5)
  oval(pen, '#74876a', 5, -45, 8.5, 8.5)
  if (aim.y >= -.25) {
    oval(pen, '#d8f09c', 4, -46, 1.8, 1.5)
    oval(pen, '#d8f09c', 10, -46, 1.6, 1.5)
  }
  pen.restore()
}

function skeletonArcher(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const side = aim.x < 0 ? -1 : 1
  oval(pen, '#1a1e1a90', 0, 1, 16, 6)
  pen.save()
  pen.scale(side, 1)
  const bone = '#e4d8b7', shade = '#aa9779'
  for (const x of [-5, 5]) line(pen, shade, [[x, -20], [x + 1, -10], [x, 0]], 3.6)
  poly(pen, '#6e4c32', [[-12, -41], [-5, -43], [-3, -23], [-10, -22]], '#2c2017')
  poly(pen, '#47434f', [[-9, -41], [6, -41], [9, -20], [-11, -19]], '#26242c')
  for (const y of [-34, -30, -26]) line(pen, bone, [[-5, y], [4, y]], 1.8)
  oval(pen, bone, 1, -48, 8.5, 8.5)
  if (aim.y >= -.25) {
    oval(pen, '#2e2b33', 0, -48, 2.2, 2.2)
    oval(pen, '#2e2b33', 6, -48, 2, 2.2)
  }
  line(pen, bone, [[5, -35], [14, -31]], 3)
  line(pen, '#b48a54', [[13, -47], [21, -38], [22, -29], [14, -17]], 2.5)
  line(pen, '#d9d4b8', [[13, -47], [12, -32], [14, -17]])
  line(pen, '#d2d8cc', [[8, -32], [28, -33]], 1.6)
  poly(pen, '#e8f0e4', [[26, -35], [32, -33], [26, -31]])
  pen.restore()
}

function shieldTrooper(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const lean = aim.x * 5
  oval(pen, '#191b18a0', 0, 2, 23, 8)
  for (const x of [-7, 7]) poly(pen, '#3b3736', [[x - 4, -22], [x + 4, -22], [x + 5, 0], [x - 5, 0]], '#1f1d1d')
  poly(pen, '#6f322d', [[-13, -45], [13, -45], [15, -18], [0, -13], [-15, -18]], '#2e1817')
  poly(pen, '#595f63', [[-11, -43], [11, -43], [12, -26], [0, -22], [-12, -26]], '#282d30')
  poly(pen, '#5f666b', [[lean - 9, -46], [lean - 8, -56], [lean, -61], [lean + 8, -56], [lean + 9, -46]], '#272c2f')
  line(pen, '#d9a966', [[lean - 8, -48], [lean + 8, -48]], 2)
  const sx = aim.x * 13
  const sy = -27 + aim.y * 6
  poly(pen, '#4a5259', [[sx - 11, sy - 16], [sx, sy - 20], [sx + 11, sy - 16], [sx + 10, sy + 10],
    [sx, sy + 18], [sx - 10, sy + 10]], '#d6ae68')
  poly(pen, '#7b322b', [[sx - 7, sy - 12], [sx + 7, sy - 12], [sx + 6, sy + 7], [sx, sy + 13], [sx - 6, sy + 7]])
  diamond(pen, '#ebca82', sx, sy - 2, 4, 5, '#42241d')
}

function spearTrooper(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const side = aim.x < 0 ? -1 : 1
  oval(pen, '#181c1890', 0, 1, 18, 6)
  pen.save()
  pen.scale(side, 1)
  for (const x of [-5, 6]) line(pen, '#3d3936', [[x, -20], [x + 1, -9], [x, 0]], 4.5)
  poly(pen, '#7a352f', [[-9, -40], [9, -40], [11, -18], [0, -14], [-11, -18]], '#301917')
  poly(pen, '#63686b', [[-8, -38], [8, -38], [9, -27], [-9, -27]], '#2c3133')
  poly(pen, '#686e73', [[-8, -43], [-6, -53], [1, -59], [8, -52], [8, -43]], '#2b3033')
  if (aim.y >= -.25) oval(pen, '#d8b58a', 2, -44, 5, 4)
  line(pen, '#6b4c30', [[-14, -18], [30, -34]], 3.2)
  poly(pen, '#cfd9db', [[28, -36], [42, -38], [30, -30]], '#485457')
  poly(pen, '#b53b31', [[22, -31], [27, -33], [25, -24]])
  pen.restore()
}

function rebelArcher(pen: Pen, direction: number) {
  const aim = directionVector(direction)
  const side = aim.x < 0 ? -1 : 1
  oval(pen, '#191d1890', 0, 1, 17, 6)
  pen.save()
  pen.scale(side, 1)
  poly(pen, '#592926', [[-10, -40], [7, -40], [12, -13], [4, -4], [-13, -7]], '#2b1514')
  for (const x of [-4, 5]) line(pen, '#463d38', [[x, -19], [x + 1, -9], [x, 0]], 4)
  poly(pen, '#6d4c3b', [[-8, -38], [7, -38], [8, -18], [-8, -18]], '#2e211b')
  poly(pen, '#6b2c28', [[-10, -42], [-8, -52], [1, -58], [10, -51], [10, -42]], '#2c1514')
  if (aim.y >= -.25) oval(pen, '#d7b589', 2, -45, 5, 4.5)
  line(pen, '#a88454', [[13, -49], [22, -39], [22, -28], [14, -16]], 2.6)
  line(pen, '#dfd9ba', [[13, -49], [11, -32], [14, -16]])
  line(pen, '#cfd4c5', [[7, -32], [28, -33]], 1.6)
  poly(pen, '#e8e2c4', [[26, -35], [32, -33], [26, -31]])
  pen.restore()
}

function treantRoot(pen: Pen) {
  oval(pen, '#192618a8', 0, 2, 20, 7)
  poly(pen, '#4c3825', [[-16, 2], [-12, -14], [-4, -27], [4, -24], [12, -11], [16, 2], [0, 6]], '#261b12')
  poly(pen, '#6c4f34', [[-10, 0], [-6, -18], [0, -32], [8, -17], [10, 1], [0, 4]], '#2d2116')
  line(pen, '#82f59e', [[-6, -2], [-4, -15], [0, -28]], 2)
  line(pen, '#a6ffb8', [[5, -3], [3, -14], [0, -24]], 1.6)
  diamond(pen, '#b4ffc5', 0, -29, 3.5, 5, '#2b6b3c')
}

function bat(pen: Pen, direction: number) {
  const face = directionVector(direction).x * 3
  oval(pen, '#17211b70', 0, 1, 13, 4)
  for (const side of [-1, 1]) {
    pen.save()
    pen.scale(side, 1)
    poly(pen, '#935b55', [[3,-23],[12,-35],[26,-40],[21,-29],[24,-22],[16,-25],[12,-17],[8,-21],[4,-15]], '#392c32')
    line(pen, '#d59477', [[4,-24],[12,-32],[22,-37],[16,-26]], 1.4)
    pen.restore()
  }
  oval(pen, '#61463d', 0,-21,6,9)
  for (const side of [-1,1]) {
    poly(pen, '#81594e', [[face+side,-26],[face+side*6,-36],[face+side*7,-25]], '#47352f')
    oval(pen, '#ffcf78', face+side*3,-24,1.3,1.2)
  }
}

function spider(pen: Pen, direction: number) {
  const face = directionVector(direction).x * 5
  oval(pen, '#17211b75', 0, 0, 18, 6)
  for (const side of [-1,1]) {
    for (let i = 0; i < 4; i++) {
      line(pen, '#b39779', [[side*4,-9],[side*(14+i*2),-20+i*4],[side*(21-i),-10+i*4]], 2)
    }
  }
  oval(pen, '#443848', -face,-14,10,8)
  diamond(pen, '#cd906a', -face,-16,3,4)
  oval(pen, '#68515a', face,-7,7,5)
  for (const x of [-3,0,3]) oval(pen, '#e9d19b', face+x,-6,1,1)
}

function bear(pen: Pen, direction: number) {
  const face = directionVector(direction).x * 8
  oval(pen, '#18211fa0', 1,1,26,9)
  for (const x of [-15,13]) {
    poly(pen, '#4c514a', [[x-7,-23],[x+6,-22],[x+7,-1],[x+3,2],[x-7,0]], '#343931')
  }
  poly(pen, '#747a68', [[-25,-29],[-20,-45],[-10,-52],[13,-49],[23,-36],[25,-19],[12,-10],[-12,-11],[-23,-16]], '#363e39')
  for (const x of [-12,0,12]) {
    poly(pen, '#98a18d', [[x-8,-39],[x-4,-50],[x+4,-53],[x+8,-43],[x,-35]], '#535c52')
  }
  for (const side of [-1,1]) oval(pen, '#52594e', face+side*12,-42,5,6)
  poly(pen, '#869081', [[face-14,-36],[face-8,-44],[face+7,-45],[face+14,-37],[face+11,-22],[face,-17],[face-11,-23]], '#3d473f')
  line(pen, '#ffc777', [[face-8,-33],[face-4,-32]], 2)
  line(pen, '#ffc777', [[face+4,-32],[face+8,-33]], 2)
  oval(pen, '#3d453c', face,-25,5,3)
}

function mossling(pen: Pen, direction: number, eyeColor: string) {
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
    oval(pen, eyeColor, eye - 5, -10, 1.2, 1.1)
    oval(pen, eyeColor, eye + 4, -10.5, 1.2, 1.1)
  }
  line(pen, '#2b392a', [[-11, -6], [-10, 1]])
  line(pen, '#99a466', [[-16, -10], [-16, -4]])
}

function thornback(pen: Pen, direction: number, eyeColor: string) {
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
      line(pen, eyeColor, [[lean + side * 3, -28], [lean + side * 6, -29]], 1.6)
    }
  }
}

function bandit(pen: Pen, direction: number, shape: 'bandit_blade' | 'bandit_slinger' | 'bandit_chief') {
  const chief = shape === 'bandit_chief'
  if (chief) pen.scale(1.18, 1.18)
  const aim = directionVector(direction)
  if (aim.x < 0) pen.scale(-1, 1)
  oval(pen, '#221c2180', 0,1,17,6)
  for (const foot of [-6,6]) {
    line(pen, '#39332e', [[foot,-19],[foot-1,-4],[foot+4,-2]], 7)
    line(pen, '#9a7850', [[foot-3,-9],[foot+2,-9]], 2)
  }
  poly(pen, chief ? '#78392f' : '#654f41', [[-8,-38],[5,-39],[13,-30],[11,-14],[2,-10],[-12,-14],[-14,-27]], '#312923')
  line(pen, '#cc9761', [[-9,-33],[6,-17]], 4)
  line(pen, '#453224', [[-10,-19],[0,-17],[10,-20]], 4)
  oval(pen, '#463930', 0,-41,10,11)
  if (aim.y >= -.25) {
    poly(pen, '#ba9369', [[-5,-44],[9,-44],[10,-39],[-4,-38]])
    line(pen, '#322c26', [[3,-42],[7,-42]], 1.6)
  }
  line(pen, chief ? '#d2a64d' : '#ad654b', [[-9,-45],[-2,-46],[8,-45]], 3)
  if (shape === 'bandit_slinger') {
    line(pen, '#d5b187', [[12,-26],[20,-40],[24,-40],[15,-24]], 1.8)
    oval(pen, '#8d8c83', 22,-40,4,3)
    oval(pen, '#a5835e', -10,-17,5,6)
  } else {
    poly(pen, chief ? '#d9b66d' : '#c2c4af', [[13,-25],[17,-25],[28,-43],[21,-39]], '#5a5950')
    line(pen, '#976d43', [[12,-22],[17,-29]], 4)
  }
}

function knight(pen: Pen, direction: number, eyeColor: string) {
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
  poly(pen, '#2d3138', [[-28, -42], [-17, -45], [-10, -40], [-11, -21], [-19, -12], [-28, -21]], '#a67b56')
  diamond(pen, '#c75a4e', -19, -29, 4, 6, '#241c1d')
  poly(pen, '#292e32', [[lean - 12, -57], [lean - 11, -70], [lean - 6, -75],
    [lean + 7, -75], [lean + 13, -67], [lean + 12, -53], [lean + 3, -47], [lean - 7, -50]], '#191e20')
  poly(pen, '#505359', [[lean - 11, -64], [lean - 8, -72], [lean + 5, -74], [lean + 10, -68],
    [lean + 1, -63], [lean - 9, -60]])
  line(pen, '#8a7f81', [[lean - 9, -70], [lean - 5, -73], [lean + 5, -74]])
  line(pen, '#101417', [[lean - 10, -59], [lean + 10, -62]], 3)
  if (aim.y >= -.25) {
    oval(pen, eyeColor, lean - 4, -59.5, 1.5, 1.4)
    oval(pen, eyeColor, lean + 4, -60.5, 1.5, 1.4)
  }
}

const formArt: Record<MorphId, (pen: Pen, direction: number, eyes: string) => void> = {
  slime: mossling, boar: thornback, skeleton, wolf, guardian, archer, fireMage, blackKnight: knight,
}

export function drawMorph(form: MorphId, direction: number) {
  const texture = canvas(112, 94)
  const pen = texture.getContext('2d')!
  pen.translate(40, 80)
  oval(pen, '#142e2d80', 0, 1, 22, 7)
  pen.scale(.91, .91)
  formArt[form](pen, direction, '#aff1e3')
  return texture
}

export function drawActor(kind: MonsterKind | 'self' | 'other' | 'merchant', direction: number, outfit?: Outfit, map: MapId = 'field') {
  if (outfit?.morph) return drawMorph(outfit.morph, direction)
  const texture = canvas(112, 94)
  const pen = texture.getContext('2d')!
  pen.translate(40, 80)
  switch (kind) {
    case 'self':
    case 'other':
    case 'merchant':
      traveler(pen, direction, kind, outfit)
      break
    default: {
      if (isDungeonBoss(kind) || (isFieldBoss(kind) && kind !== 'cinderKnight')) {
        drawBoss(pen, kind as DrawnBoss, direction)
        break
      }
      const floor = dungeonFloor(map)
      const { shape, tone } = MONSTERS[kind]
      const dungeonEye = floor?.color ?? (tone === 'cave' ? '#f5d98b' : tone === 'crypt' ? '#96e3df' : undefined)
      if (tone === 'cave') pen.filter = 'saturate(.48) brightness(.83)'
      if (tone === 'crypt' && map !== 'manor') pen.filter = 'saturate(.48) hue-rotate(105deg) brightness(.70)'
      if (floor && floor.depth > 2) pen.filter = `saturate(.70) hue-rotate(${floor.depth * 24}deg) brightness(.82)`
      switch (shape) {
        case 'manor_witch': {
          const lean = directionVector(direction).x*3
          poly(pen,'#4c3659',[[-7,-40],[7,-40],[11,-20],[19,-4],[3,-8],[-7,-4],[-17,-8],[-10,-25]],'#b39ab7')
          line(pen,'#b9819c',[[-5,-36],[-1,-25],[-7,-11]],2.5)
          oval(pen,'#b49caa',lean,-44,7,8)
          poly(pen,'#47304e',[[-18,-48],[-6,-54],[2,-70],[12,-72],[7,-65],[9,-55],[18,-49],[4,-46]],'#bc9abe')
          line(pen,'#d5b16d',[[-5,-54],[2,-52],[9,-54]],2)
          line(pen,'#baa37f',[[14,-4],[19,-39],[17,-45]],2.5)
          diamond(pen,'#f5ace8',18,-44,4,6)
          break
        }
        case 'floating_tome':
          poly(pen,'#873c54',[[-20,-24],[-4,-17],[1,-18],[18,-26],[17,-12],[1,-6],[-18,-12]],'#dbb984')
          for (const s of [-1,1]) {
            poly(pen,'#e5d4b3',[[0,-18],[s*8,-24],[s*18,-24],[s*16,-13],[s*5,-12],[0,-8]],'#baa389')
            line(pen,'#926c69',[[s*4,-16],[s*9,-19],[s*14,-19]],1.4)
          }
          break
        case 'imp':
          for (const s of [-1,1]) {
            poly(pen,'#813d50',[[s*4,-15],[s*18,-24],[s*16,-12],[s*10,-14],[s*7,-9]],'#b36a63')
            line(pen,'#844d4a',[[s*4,-8],[s*7,-2],[s*10,0]],3)
          }
          oval(pen,'#a46055',0,-13,7,9)
          oval(pen,'#bc7962',0,-23,8,7)
          for (const s of [-1,1]) {
            poly(pen,'#d4b285',[[s*4,-27],[s*10,-34],[s*8,-25]])
            oval(pen,'#ffdf80',s*3,-24,1.7,1.1)
          }
          break
        case 'enchanted_armor':
          knight(pen,direction,'#a3f3ff')
          poly(pen,'#263945',[[-10,-48],[6,-50],[9,-45],[-5,-42]],'#9bb8c3')
          line(pen,'#a2edee',[[-7,-46],[5,-48]],2.3)
          diamond(pen,'#a1e9ee',0,-28,3,5)
          break
        case 'bandit_blade': case 'bandit_slinger': case 'bandit_chief': bandit(pen, direction, shape); break
        case 'poisonToad': poisonToad(pen, direction); break
        case 'darkCaster': shadowCaster(pen, direction); break
        case 'skeletonSoldier': skeleton(pen, direction); break
        case 'skeletonKnight':
          pen.scale(1.17, 1.17)
          skeleton(pen, direction)
          poly(pen, '#607482', [[-10,-40],[8,-40],[10,-30],[0,-24],[-10,-31]], '#35444d')
          pen.translate(-13, -23)
          shield(pen)
          break
        case 'caveBat': bat(pen, direction); break
        case 'silkSpider': spider(pen, direction); break
        case 'stoneBear': bear(pen, direction); break
        case 'mossling': mossling(pen, direction, dungeonEye ?? '#dcac62'); break
        case 'thornback': thornback(pen, direction, dungeonEye ?? '#e19d5b'); break
        case 'cinderKnight': knight(pen, direction, dungeonEye ?? '#fa735c'); break
        case 'scarecrow': scarecrow(pen, direction); break
        case 'forest_wolf':
          oval(pen, '#19221888', 0, 1, 20, 6)
          wolf(pen, direction)
          break
        case 'goblin_slinger': goblinSlinger(pen, direction); break
        case 'zombie': zombieArt(pen, direction); break
        case 'skeleton_archer': skeletonArcher(pen, direction); break
        case 'shield_trooper': shieldTrooper(pen, direction); break
        case 'spear_trooper': spearTrooper(pen, direction); break
        case 'rebel_archer': rebelArcher(pen, direction); break
        case 'treant_root': treantRoot(pen); break
      }
    }
  }
  return texture
}

export function drawIcon(target: HTMLCanvasElement, icon: Icon, rare = false) {
  const pen = target.getContext('2d')!
  pen.clearRect(0, 0, target.width, target.height)
  pen.save()
  pen.translate(target.width / 2, target.height / 2)
  pen.scale(target.width / 32, target.height / 32)
  if (isTrophy(icon)) {
    pen.save()
    drawIconBody(pen, BOSS_GEAR[icon].icon)
    pen.restore()
    pen.strokeStyle = '#edc06a'
    pen.lineWidth = 1.5
    pen.strokeRect(-14.5, -14.5, 29, 29)
    diamond(pen, '#fff2ac', 11,-10,2,3)
  } else {
    drawIconBody(pen, icon)
    if (rare || icon === 'reflectShield' || icon === 'manaHelm') {
      pen.strokeStyle = '#edc06a'
      pen.lineWidth = 1.5
      pen.strokeRect(-14.5, -14.5, 29, 29)
      diamond(pen, '#fff2ac', 11, -10, 2, 3)
    }
  }
  pen.restore()
}

const manorIcons: Partial<Record<Icon,Icon>> = {
  manor_armor:'mail', manor_helm:'helm', manor_gloves:'gloves', manor_greaves:'greaves',
  manor_boots:'boots', manor_blade:'blade', manor_greatblade:'greatblade', manor_staff:'staff',
}
function drawIconBody(pen: Pen, icon: Icon) {
  const manor = manorIcons[icon]
  if (manor) {
    pen.save()
    pen.filter = 'sepia(.45) hue-rotate(278deg)'
    drawIconBody(pen,manor)
    pen.restore()
    diamond(pen,'#bc6888',8,7,5,6,'#f2d199')
    diamond(pen,'#f5d4ca',8,7,2,3)
    return
  }
  if (icon === 'teleport_scroll' || icon === 'bless_teleport') {
    const blessed = icon === 'bless_teleport'
    poly(pen, blessed ? '#f2cf78' : '#d7b77f', [[-10,-10],[7,-12],[11,-8],[9,-4],[9,10],[-8,12],[-11,8],[-8,4]], '#52454d')
    oval(pen, blessed ? '#7d4fa6' : '#3f7f9c', 0, 0, 6, 7)
    oval(pen, blessed ? '#e7c8ff' : '#bfeaf2', 0, 0, 3, 4)
    if (blessed) line(pen, '#fff2b1', [[-7,-7],[-5,-9],[-7,-9],[-5,-7]], 1.4)
    return
  }
  if (icon.startsWith('bless_') || icon.startsWith('ward_')) {
    const ward = icon.startsWith('ward_')
    poly(pen,ward ? '#8ed9cf' : '#f2cf78',[[-10,-10],[7,-12],[11,-8],[9,-4],[9,10],[-8,12],[-11,8],[-8,4]],'#52454d')
    if (ward) poly(pen,'#387c84',[[-7,-6],[6,-7],[5,0],[0,5],[-5,1]],'#eef9df')
    else poly(pen,'#ad6c33',[[0,-10],[2,-5],[7,-4],[2,-1],[1,4],[-2,0],[-7,-2],[-2,-5]],'#fff2b1')
    line(pen,'#68536e',icon.endsWith('blade') ? [[-5,9],[4,4]] : [[-4,5],[4,5],[3,8],[0,10],[-3,8],[-4,5]],2)
    return
  }
  if (isBlade(icon)) {
    const scale = icon === 'zweihander' ? .68 : icon === 'damascus' ? .82 : .93
    pen.scale(scale, scale)
    forgedBlade(pen, icon, -8, 8, .78, 0)
  } else if (icon === 'mace' || icon === 'axe' || icon === 'rapier') {
    pen.scale(.79, .79)
    poleWeapon(pen, icon, -9, 10, .72)
  } else if (icon === 'orb') {
    oval(pen, '#443955', 0,8,10,4)
    oval(pen, '#9e88c1', 0,-1,10,10)
    oval(pen, '#dfdafa', -3,-5,4,3)
    line(pen, '#e4c591', [[-9,7],[0,10],[9,7]], 2)
  } else if (icon.startsWith('waystone')) {
    poly(pen, '#4a7e90', [[-11,6],[-9,-6],[-2,-13],[8,-10],[12,3],[6,12],[-5,13]], '#a7dbdc')
    line(pen, '#c7f4e4', [[-9,0],[-6,-7],[-2,-10]])
    pen.fillStyle = '#fff4c7'
    pen.font = 'bold 15px sans-serif'
    pen.textAlign = 'center'
    pen.fillText(icon.slice(8), 1, 7)
  } else if (isSkill(icon)) {
    const { job, effect } = SKILLS[icon]
    const ink = job === 'keeper' ? '#ffbd77' : '#95e5da'
    const ground = job === 'keeper' ? '#6c4031' : '#314d59'
    poly(pen, ground, [[-12, -7], [0, -14], [12, -7], [12, 7], [0, 14], [-12, 7]], ink)
    if (effect.kind === 'wave') {
      for (const r of [4, 8]) { pen.strokeStyle = ink; pen.beginPath(); pen.ellipse(0, 1, r, r * .55, 0, 0, Math.PI * 2); pen.stroke() }
      if (icon === 'fault') line(pen, ink, [[-5, 9], [1, 2], [-1, -3], [5, -9]], 2)
    } else if (icon === 'ember_will') {
      poly(pen, '#ffc36b', [[0,-10], [2,-3], [6,-5], [7,2], [3,8], [-4,8], [-7,2], [-3,-2]])
    } else if (effect.kind === 'rush') {
      poly(pen, '#ff6975', [[1,-10], [7,1], [6,6], [2,9], [-4,8], [-7,3], [-5,-1]])
    } else if (effect.kind === 'regen') {
      poly(pen, '#96daa8', [[-7,6], [-6,-2], [0,-7], [8,-8], [7,0], [2,6]])
      line(pen, ground, [[-6,6],[4,-4]])
    } else if (effect.kind === 'ward') {
      poly(pen, ink, [[-6, -6], [0, -4], [6, -6], [5, 2], [0, 8], [-5, 2]])
      diamond(pen, ground, 0, 0, 2, 3)
    } else if (effect.kind === 'heal') {
      line(pen, ink, [[-6, 0], [6, 0]], 3)
      line(pen, ink, [[0, -6], [0, 6]], 3)
    } else if (effect.kind === 'haste') {
      for (const y of [-5, 1, 7]) line(pen, ink, [[-7,y+1],[2,y+1],[7,y-4]], 2)
    } else if (effect.kind === 'blink') {
      for (const x of [-4, 2]) line(pen, ink, [[x - 2, -6], [x + 3, 0], [x - 2, 6]], 2)
    } else if (effect.kind === 'slow' || effect.kind === 'stun') {
      line(pen, ink, [[-8, -2], [-4, 3], [0, -5], [3, 5], [8, -3]], 2)
    } else {
      poly(pen, ink, [[-7, 8], [-3, -1], [8, -9], [3, 2]])
      diamond(pen, ground, 1, -1, 1, 2)
    }
  } else if (icon === 'book') {
    poly(pen, '#946646', [[-10, -9], [7, -12], [11, -8], [10, 9], [-7, 12], [-10, 9]], '#332b24')
    line(pen, '#edd29d', [[-8, 8], [8, 5], [9, 8], [-7, 11]], 2)
    diamond(pen, '#efbe77', 0, -2, 3, 4)
  } else if (icon === 'gold') {
    oval(pen, '#302a1b', 0, 7, 10, 4)
    oval(pen, '#b57132', -2, 1, 8, 6)
    oval(pen, '#e1a74f', -2, -1, 8, 6)
    oval(pen, '#f5ce72', -2, -2, 6, 3.5)
    oval(pen, '#b36c32', 5, 5, 6.5, 4.5)
    oval(pen, '#edb559', 5, 3, 6.5, 4.5)
    line(pen, '#ffda8c', [[1, 2], [4, 0], [9, 2]], 1.2)
  } else if (icon === 'experience' || icon === 'finePotion' || icon === 'royalPotion' || icon === 'mana' || icon === 'potion' || icon === 'wind' || icon === 'spark' || icon === 'gleam') {
    const liquid = { experience: '#77ded4', finePotion: '#df6356', royalPotion: '#ec3967', mana: '#6ca8ce', potion: '#c57755', wind: '#75b88d', spark: '#d9a659', gleam: '#a39de4' }[icon]
    poly(pen, '#5e352f', [[-4, -9], [4, -9], [4, -4], [8, 1], [7, 9], [4, 12], [-4, 12],
      [-7, 9], [-8, 1], [-4, -4]], '#212c29')
    poly(pen, liquid, [[-6, 1], [0, 3], [6, 1], [7, 5], [5, 10], [-4, 10], [-6, 8]])
    line(pen, '#f1bb94', [[-4, 0], [-5, 4], [-4, 7]], 1.4)
    line(pen, '#c99f67', [[-4, -10], [4, -10]], 3.5)
    line(pen, '#b6a37a', [[-5, -7], [5, -7]], 1.2)
    if (icon !== 'potion') diamond(pen, '#f2e7bf', 2, 3, 2, 3.5)
  } else if (icon === 'stone') {
    poly(pen, '#478f95', [[-9,2],[-4,-10],[4,-13],[9,-3],[6,8],[-2,12]], '#233e47')
    poly(pen, '#a2e9dc', [[-4,-10],[4,-13],[2,0],[-2,9],[-4,2]])
    line(pen, '#d6fff1', [[-7,2],[-3,-8],[1,-10]])
  } else if (icon === 'staff') {
    line(pen, '#c6a278', [[-8, 12], [7, -10]], 3)
    diamond(pen, '#92dedf', 7, -10, 4, 5)
  } else if (icon === 'return') {
    poly(pen, '#8abaa6', [[-9, 6], [-7, -5], [2, -12], [10, -4], [8, 8], [-1, 12]], '#394d46')
    diamond(pen, '#dcf5cb', 1, 0, 3, 6)
  } else if (icon === 'vest' || icon === 'mail' || icon === 'robe') {
    poly(pen, icon === 'robe' ? '#6884b5' : icon === 'vest' ? '#ac835c' : '#828d91', [[-7, -11], [-2, -9], [2, -9], [7, -11],
      [12, -6], [9, -2], [8, 10], [0, 13], [-8, 10], [-9, -2], [-12, -6]], '#292c26')
    line(pen, '#ede0b1', [[-8, -5], [0, -2], [8, -5]], 1.5)
    line(pen, '#534638', [[-7, 6], [0, 8], [7, 6]], 2)
  } else if (icon === 'shield') {
    shield(pen)
  } else if (icon === 'reflectShield') {
    reflectShieldArt(pen)
  } else if (icon === 'manaHelm') {
    poly(pen, '#4d73b0', [[-11,6],[-10,-4],[-5,-11],[0,-13],[6,-10],[11,-3],[11,5],[6,10],[4,3],[-6,3],[-8,9]], '#263859')
    line(pen, '#f2ca77', [[-10,2],[0,-1],[10,0]], 2)
    diamond(pen, '#92eaff', 0, -7, 3.5, 5, '#e8c474')
  } else if (icon === 'riceBall') {
    poly(pen, '#f4f0e4', [[0, -12], [12, 8], [8, 11], [-8, 11], [-12, 8]], '#6e685c')
    poly(pen, '#253528', [[-7, 1], [7, 1], [8, 11], [-8, 11]], '#162118')
    oval(pen, '#ffffff', -3, -4, 2, 1.5)
    oval(pen, '#dfd8c5', 3, -2, 1.5, 1.2)
  } else if (icon === 'sap') {
    poly(pen, '#4c3a25', [[-4,-10],[4,-10],[4,-5],[9,1],[8,10],[4,12],[-4,12],[-8,10],[-9,1],[-4,-5]], '#222b1e')
    poly(pen, '#6ed87e', [[-7,1],[0,3],[7,1],[7,9],[4,11],[-4,11],[-7,9]])
    diamond(pen, '#e8ff9c', 0, 5, 3, 4)
    poly(pen, '#7ca853', [[-3,-11],[3,-13],[6,-9],[0,-8]], '#2e4523')
  } else if (icon === 'reviveStone') {
    poly(pen, '#59b5c9', [[0,-13],[10,-4],[7,10],[0,13],[-7,10],[-10,-4]], '#f3d485')
    poly(pen, '#aef3f7', [[0,-10],[6,-3],[0,6],[-6,-3]])
    line(pen, '#fff8d4', [[0,-6],[0,6]], 2.2)
    line(pen, '#fff8d4', [[-4,-1],[4,-1]], 2.2)
  } else if (icon === 'hood') {
    poly(pen, '#849cbb', [[-10,9],[-9,-4],[-2,-13],[5,-10],[10,-2],[11,10],[4,7],
      [6,0],[2,-5],[-4,-3],[-6,3],[-4,7]], '#364255')
    line(pen, '#c7d4d0', [[-8,0],[-4,-6],[1,-8]], 1.5)
  } else if (icon === 'helm') {
    poly(pen, '#83928d', [[-11,6],[-10,-4],[-6,-10],[0,-12],[7,-9],[11,-3],[11,5],[7,10],[5,3],[-7,3],[-8,9]], '#313d37')
    line(pen, '#e0c79d', [[-10,2],[-2,-1],[9,-1]], 2)
    line(pen, '#acbab1', [[0,-10],[1,-3]], 2)
  } else if (icon === 'gloves') {
    poly(pen, '#b9966b', [[-7,10],[-7,4],[-12,-2],[-11,-6],[-7,-5],[-4,-1],[-6,-10],[-3,-12],
      [-1,-5],[0,-13],[3,-13],[4,-5],[6,-11],[9,-10],[8,-2],[11,-6],[13,-4],[9,5],[5,10]], '#46392e')
    line(pen, '#f4d69d', [[-6,6],[5,8]], 2)
  } else if (icon === 'greaves') {
    for (const x of [-5,5]) {
      poly(pen, '#83918f', [[x-4,-9],[x,-12],[x+4,-8],[x+3,7],[x,12],[x-3,9]], '#394341')
      line(pen, '#d8c298', [[x-3,-5],[x,-3],[x+3,-5]], 2)
      line(pen, '#bccebc', [[x,0],[x,8]])
    }
  } else if (icon === 'boots') {
    poly(pen, '#997653', [[-5,-11],[7,-10],[5,0],[8,4],[13,7],[12,10],[-7,10],[-9,6],[-5,0]], '#49392b')
    line(pen, '#ead3a1', [[-5,-8],[6,-7]], 2)
    line(pen, '#d7af78', [[-7,7],[0,8],[11,8]], 2)
  } else if (icon === 'belt') {
    poly(pen, '#98744c', [[-13,-4],[-4,-2],[5,-3],[12,-7],[13,0],[5,5],[-4,6],[-13,3]], '#503b29')
    pen.strokeStyle = '#edc477'; pen.lineWidth = 2.3; pen.strokeRect(-3,-3,8,8)
    line(pen, '#f5d791', [[1,0],[5,0]], 1.5)
  } else if (icon === 'necklace') {
    line(pen, '#e1b878', [[-11,-9],[-9,0],[-5,5],[0,8],[6,4],[10,-2],[11,-10]], 2)
    diamond(pen, '#8cd1c0', 0, 8, 4, 5, '#e5cd96')
  } else if (icon === 'gold_earring' || icon === 'earring' || icon === 'ruby' || icon === 'ring') {
    const earring = icon !== 'ring'
    pen.beginPath()
    pen.ellipse(0, earring ? -4 : 2, earring ? 5 : 8, earring ? 6 : 9, .35, 0, Math.PI * 2)
    pen.strokeStyle = '#e5bf73'
    pen.lineWidth = 2.5
    pen.stroke()
    diamond(pen, icon === 'ruby' ? '#e86055' : icon === 'gold_earring' ? '#f4c754' : earring ? '#95d0c4' : '#ce836c', earring ? -1 : 3, earring ? 7 : -6, 4.5, 5, '#f4d696')
  } else if (icon === 'morphScroll' || icon === 'bladeScript' || icon === 'coatScript') {
    poly(pen, '#d7b77f', [[-9, -10], [8, -12], [11, -7], [8, -4], [8, 10], [-7, 12],
      [-10, 9], [-8, 5]], '#50422d')
    line(pen, '#8f7248', [[-7, 9], [7, 7]], 2)
    const ink = icon === 'morphScroll' ? '#397869' : icon === 'bladeScript' ? '#994b43' : '#63618d'
    diamond(pen, ink, 0, -1, 4, 5)
    line(pen, '#efdab2', [[-1, 1], [2, -2]], 1.2)
  } else {
    const large = icon === 'greatblade'
    pen.scale(large ? .72 : .93, large ? .72 : .93)
    sword(pen, large ? -9 : -7, large ? 10 : 7, .83, large, 0, icon === 'dagger')
  }
}
