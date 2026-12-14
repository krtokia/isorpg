import type { DungeonBoss } from '../../../shared/src/floors.js'
import type { FieldBossId } from '../../../shared/src/zones.js'
import { directionVector } from './geometry.js'
import { diamond, line, oval, poly } from './terrain.js'

type Pen = CanvasRenderingContext2D
type Art = (p: Pen) => void
const ink = '#222335'
const ivory = '#f2deb2'

function crown(p: Pen, y: number, w: number, gem: string) {
  poly(p, '#b68746', [[-w,y],[-w-2,y-11],[-5,y-5],[0,y-15],[5,y-5],[w+2,y-11],[w,y],[0,y+4]], '#4e392c')
  line(p, '#fae1a2', [[-w,y-2],[0,y+1],[w,y-2]], 2)
  diamond(p, gem, 0, y-4, 3, 5)
}

function crystal(p: Pen, x: number, y: number, w: number, h: number, base: string, light: string) {
  poly(p, base, [[x-w,y],[x-w*.8,y-h*.65],[x,y-h],[x+w,y-h*.55],[x+w*.7,y-2],[x,y+3]], ink)
  poly(p, light, [[x-w*.8,y-h*.65],[x,y-h],[x+1,y-5],[x-w,y]])
}

const queen: Art = p => {
  oval(p,'#32595a',0,-8,32,13)
  oval(p,'#61b2aa',0,-20,28,23)
  for (const x of [-22,-11,0,11,22]) oval(p, '#80cbbb', x,-8,9,8)
  oval(p,'#baead6',-9,-31,9,4)
  for (const x of [-9,9]) { oval(p,ink,x,-21,4,5); diamond(p,'#ffedaa',x,-22,2,2) }
  crown(p,-41,15,'#9fefde')
}

const night: Art = p => {
  poly(p,'#5d344d',[[-12,-59],[12,-61],[29,-7],[17,-12],[9,-1],[-26,-5]],ink)
  for (const x of [-10,10]) crystal(p,x,-1,8,30,'#374251','#717685')
  crystal(p,0,-17,20,42,'#414957','#77849a')
  for (const x of [-19,19]) crystal(p,x,-38,10,21,'#465160','#939bad')
  poly(p,'#b29f7b',[[-30,-53],[-12,-50],[-13,-29],[-22,-22],[-33,-37]],ink)
  crystal(p,-23,-31,6,16,'#4c445b','#91839d')
  line(p,'#c4a25e',[[20,-17],[27,-40]],4)
  poly(p,'#b9becd',[[22,-34],[24,-51],[35,-75],[34,-48],[27,-33]],ink)
  line(p,'#ddc082',[[18,-36],[32,-32]],3)
  crystal(p,0,-50,12,20,'#30394a','#647487')
  crown(p,-65,10,'#d798ab')
  line(p,'#ffb8b0',[[-7,-57],[0,-56],[7,-59]],2.5)
}

const giant: Art = p => {
  for (const x of [-12,12]) crystal(p,x,-1,11,26,'#534948','#99816b')
  crystal(p,0,-19,22,39,'#695c55','#a5967c')
  for (const x of [-25,25]) crystal(p,x,-14,11,34,'#5d5356','#968472')
  for (const y of [-28,-35,-42]) line(p,'#433f43',[[-15,y-2],[-4,y+2],[14,y-4]],2)
  crystal(p,-1,-46,14,21,'#746866','#bcaa91')
  line(p,'#ffdf8d',[[-9,-54],[-3,-52],[7,-55]],3)
}

const bones: Art = p => {
  poly(p,'#494753',[[-14,-48],[13,-49],[22,-8],[0,-3],[-22,-9]],ink)
  for (const side of [-1,1]) {
    line(p,ivory,[[side*6,-24],[side*11,-13],[side*9,-2],[side*15,-1]],5)
    line(p,ivory,[[side*11,-47],[side*22,-36],[side*19,-26]],5)
    for(const y of [-42,-36,-30]) line(p,'#cfbca2',[[0,y+3],[side*10,y],[side*12,y-4]],3)
  }
  line(p,'#c8b896',[[0,-47],[0,-22]],4)
  oval(p,ivory,0,-55,12,10)
  for (const x of [-5,5]) oval(p,'#3c333f',x,-55,4,3)
  crown(p,-63,9,'#ef9c75')
  line(p,'#b8a988',[[21,-4],[23,-58]],3)
  poly(p,ivory,[[20,-56],[27,-68],[34,-63],[29,-62],[25,-53]],ink)
}

const spinner: Art = p => {
  for(const x of [-28,-18,18,28]) line(p,'#afa1c3',[[x,-41],[x*.8,-22],[x,-9]],1)
  poly(p,'#634f78',[[-8,-46],[7,-48],[15,-30],[27,-8],[13,-10],[6,-2],[-4,-8],[-19,-3],[-26,-10]],ink)
  poly(p,'#917599',[[-9,-39],[0,-32],[6,-44],[2,-14],[-10,-7]],ink)
  for(const x of [-1,1]) line(p,'#bea5b3',[[x*8,-40],[x*19,-31],[x*29,-42]],4)
  poly(p,'#473950',[[-13,-46],[-8,-62],[9,-75],[7,-61],[16,-48],[1,-42]],ink)
  line(p,'#e9badf',[[-5,-50],[4,-51]],2)
  for(const x of [-30,30]) diamond(p,'#debadb',x,-45,3,5)
}

const furnace: Art = p => {
  for(const x of [-16,16]) crystal(p,x,-1,10,25,'#4f4142','#916555')
  poly(p,'#563f43',[[-23,-16],[-25,-46],[-13,-58],[15,-58],[25,-44],[22,-15],[0,-9]],ink)
  for(const x of [-13,2,14]) poly(p,'#f39c55',[[x-5,-54],[x-4,-66],[x,-62],[x+4,-76],[x+6,-62],[x+4,-51]])
  oval(p,'#e88243',0,-33,16,18); oval(p,'#ffda74',0,-30,8,12)
  for(const x of [-9,0,9]) line(p,'#6b4a43',[[x,-49],[x+1,-17]],3)
  for(const x of [-26,26]) crystal(p,x,-16,9,25,'#5b5351','#9a7c6a')
}

const wyvern: Art = p => {
  for(const side of [-1,1]) {
    const s = (x:number) => side*x
    poly(p,'#6396ac',[[s(6),-34],[s(18),-63],[s(37),-70],[s(29),-53],[s(36),-43],[s(22),-44],[s(25),-32],[s(15),-37]],ink)
    line(p,'#c7eeeb',[[s(7),-34],[s(18),-59],[s(36),-69]],2)
  }
  poly(p,'#526e8c',[[-11,-26],[7,-34],[17,-12],[28,-8],[33,-16],[31,-3],[17,-3],[3,-11],[-13,-9]],ink)
  crystal(p,0,-15,12,36,'#6c9fb2','#a7d9dd')
  poly(p,'#91c3cd',[[-12,-39],[-19,-44],[-11,-52],[-14,-65],[-4,-58],[6,-63],[3,-53],[8,-43]],ink)
  diamond(p,'#fff2bc',-10,-49,2.5,2)
}

const stag: Art = p => {
  for(const s of [-1,1]) {
    line(p,'#b4a287',[[s*8,-45],[s*21,-56],[s*28,-75]],4)
    line(p,'#dac8a6',[[s*17,-53],[s*14,-68],[s*18,-73]],3)
    line(p,'#b4a287',[[s*23,-60],[s*32,-62],[s*35,-69]],3)
    line(p,'#865953',[[s*9,-28],[s*17,-17],[s*12,-1]],5)
  }
  crystal(p,0,-16,16,29,'#783f41','#af6951')
  poly(p,'#995747',[[-12,-44],[-19,-52],[-6,-50],[6,-50],[19,-53],[12,-42],[7,-29],[0,-25],[-7,-32]],ink)
  for(const x of [-7,7]) diamond(p,'#ffe2aa',x,-40,3,2)
}

const moth: Art = p => {
  for(const s of [-1,1]) {
    poly(p,'#8c729f',[[s*3,-42],[s*16,-62],[s*35,-70],[s*32,-47],[s*18,-33],[s*32,-31],[s*27,-17],[s*14,-10],[s*5,-28]],ink)
    diamond(p,'#ddbfce',s*22,-48,7,10,'#5e496d')
    diamond(p,'#7d6191',s*22,-48,3,5)
    line(p,'#e9ced6',[[s*4,-45],[s*9,-61],[s*16,-66]],2)
  }
  crystal(p,0,-12,7,39,'#7f6693','#d8b5d2')
  oval(p,'#e2c4d2',0,-48,7,7)
}

const maw: Art = p => {
  oval(p,'#51474a',0,-15,31,17)
  for(const x of [-21,-10,0,11,22]) crystal(p,x,-16,8,32-Math.abs(x)/2,'#63514a','#ad8864')
  oval(p,'#ab8361',0,-32,27,23)
  oval(p,'#392c39',0,-32,22,18)
  for(const x of [-16,-8,0,8,16]) {
    const dy = Math.abs(x)*.37
    poly(p,ivory,[[x-4,-48+dy],[x+4,-48+dy],[x,-36+dy]],ink)
    poly(p,'#d3b38d',[[x-3,-16-dy],[x+4,-16-dy],[x+1,-26-dy]],ink)
  }
  for(const x of [-20,20]) {
    crystal(p,x,-44,7,19,'#7c6153','#bb9970')
    diamond(p,'#ffe7a0',x,-51,3,3)
  }
}

const tiller: Art = p => {
  // Heavy bronze-iron clockwork farm machine with twin front plow blades
  for (const x of [-18, 16]) {
    oval(p, '#3c3631', x, -6, 12, 9)
    oval(p, '#6d6253', x, -6, 7, 5)
    oval(p, '#262320', x, -6, 3, 2)
  }
  poly(p, '#6c583f', [[-24, -13], [-22, -40], [-8, -50], [16, -48], [24, -36], [23, -12], [0, -8]], ink)
  poly(p, '#9c7c51', [[-20, -18], [-19, -38], [-6, -46], [10, -45], [12, -22], [-10, -16]], '#4a3a26')
  // Smokestack & warm boiler core
  poly(p, '#48433f', [[-16, -45], [-16, -65], [-7, -65], [-7, -45]], ink)
  oval(p, '#d48a46', -11.5, -67, 6, 3)
  oval(p, '#f5c26b', 0, -29, 8, 8)
  oval(p, '#fff1b3', 0, -29, 4, 4)
  // Twin gleaming iron plow blades raised forward
  for (const dy of [-8, 4]) {
    poly(p, '#93a1a3', [[14, -22 + dy], [31, -30 + dy], [39, -18 + dy], [27, -10 + dy], [14, -14 + dy]], '#343c3d')
    line(p, '#e4f0ed', [[30, -28 + dy], [37, -18 + dy], [27, -11 + dy]], 2)
  }
  // Armored visor eye
  poly(p, '#3a342e', [[2, -46], [16, -45], [17, -37], [3, -38]], ink)
  line(p, '#ffae5c', [[6, -42], [14, -41]], 2.5)
}

const treantArt: Art = p => {
  // Ancient tree spirit with gnarled root legs, moss canopy, glowing emerald core
  for (const x of [-15, 0, 15]) {
    poly(p, '#4f3a29', [[x - 6, -24], [x + 6, -24], [x + 9, -2], [x + 4, 2], [x - 8, 1]], ink)
  }
  poly(p, '#5e4530', [[-20, -18], [-17, -50], [0, -58], [18, -48], [20, -16], [0, -12]], ink)
  poly(p, '#795a3e', [[-14, -20], [-12, -47], [-1, -53], [6, -44], [5, -18]])
  // Gnarled raised branch arms
  for (const s of [-1, 1]) {
    line(p, '#59402c', [[s * 16, -40], [s * 29, -46], [s * 34, -33]], 7)
    line(p, '#7d5f42', [[s * 17, -41], [s * 28, -46]], 2.5)
    oval(p, '#3e6d3d', s * 31, -46, 10, 7)
    oval(p, '#639b55', s * 29, -49, 6, 4)
  }
  // Lush leaf canopy crown
  oval(p, '#2f5732', 0, -61, 28, 16)
  oval(p, '#487d45', -8, -66, 17, 11)
  oval(p, '#5d9852', 9, -63, 15, 10)
  oval(p, '#84bf6b', -4, -71, 10, 5)
  // Glowing emerald spirit eyes & heart core
  diamond(p, '#8df7a7', 0, -27, 4.5, 7, '#275938')
  for (const x of [-7, 7]) oval(p, '#a6ffb8', x, -42, 3, 2.2)
}

const necroArt: Art = p => {
  // Tall dark archmage with horned bone mantle and skull staff
  poly(p, '#2f243b', [[-14, -50], [14, -50], [24, -4], [6, 1], [-22, -4]], ink)
  poly(p, '#4b375e', [[-10, -48], [10, -48], [14, -14], [0, -6], [-13, -15]], '#281d34')
  line(p, '#b487d6', [[-10, -44], [0, -34], [10, -44]], 2)
  line(p, '#9b74bd', [[0, -34], [0, -8]], 2)
  // Horned bone shoulder mantle
  for (const s of [-1, 1]) {
    poly(p, ivory, [[s * 10, -48], [s * 22, -55], [s * 25, -66], [s * 17, -56], [s * 16, -42]], '#473e4c')
  }
  // Hood & glowing violet eyes
  poly(p, '#3d2c4f', [[-12, -49], [-11, -63], [0, -74], [11, -63], [12, -49], [0, -44]], ink)
  poly(p, '#1c1424', [[-8, -53], [0, -61], [8, -53], [0, -47]])
  for (const x of [-4, 4]) oval(p, '#e09eff', x, -54, 2.2, 1.8)
  // Floating skull staff
  line(p, '#78687a', [[21, -2], [24, -64]], 3.5)
  oval(p, ivory, 24, -68, 7, 7)
  for (const x of [22, 26]) oval(p, '#331d47', x, -68, 1.8, 1.8)
  diamond(p, '#d387ff', 24, -77, 3.5, 5)
}

export type DrawnBoss = DungeonBoss | Exclude<FieldBossId, 'cinderKnight'>

export const bossHeights: Record<DrawnBoss, number> = {
  poolCrown: 57, vaultKnight: 77, shaleGiant: 68, ribWarden: 78, veilSpinner: 75,
  kilnHeart: 76, rimeWing: 70, ironStag: 75, prismMoth: 70, riftMaw: 64,
  tiller_machine: 72, treant: 80, necromancer: 80,
}

const art: Record<DrawnBoss, Art> = {
  poolCrown: queen, vaultKnight: night, shaleGiant: giant, ribWarden: bones, veilSpinner: spinner,
  kilnHeart: furnace, rimeWing: wyvern, ironStag: stag, prismMoth: moth, riftMaw: maw,
  tiller_machine: tiller, treant: treantArt, necromancer: necroArt,
}

export function drawBoss(p: Pen, kind: DrawnBoss, direction: number) {
  const aim = directionVector(direction)
  oval(p,'#151424a6',0,1,33,10)
  p.scale(aim.x < 0 ? -1 : 1, 1)
  p.transform(1,0, -.044 * Math.abs(aim.x),1,0,0)
  art[kind](p)
}
