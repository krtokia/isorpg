import { bossHeights } from './bosses.js'
import type { DrawnBoss } from './bosses.js'
import { isSkill, SKILLS } from '../../../shared/src/skills.js'
import Phaser from 'phaser'
import { GroundWalk } from '../ground-walk.js'
import { isBoss, isDungeonBoss, isFieldBoss, monsterName, MONSTERS } from '../../../shared/src/content.js'
import { FIELD_MAP, inWitchRoom, getTile, MAPS, MERCHANT, SPAWN, tileNoise } from '../../../shared/src/map.js'
import type { MapId, Point } from '../../../shared/src/map.js'
import { RULES } from '../../../shared/src/generated/tables.js'
import type { ClientMessage, DropView, GameEvent, MonsterView, PlayerView, ServerMessage } from '../../../shared/src/protocol.js'
import { ACTOR_ORIGIN, drawActor, drawIcon, itemIcon, ICONS } from './actors.js'
import { directionVector, dropOffset, HALF_H, HALF_W, project, unproject } from './geometry.js'
import { canvas, drawFeature, drawMinimapBase, drawTerrainChunks, minimapPoint } from './terrain.js'

type State = Extract<ServerMessage, { type: 'state' }>
type Actor = PlayerView | MonsterView
type MapInput = Extract<ClientMessage, { type: 'move' | 'attack' | 'pickup' | 'shopOpen' }>

interface Figure {
  object: Phaser.GameObjects.Container
  label: Phaser.GameObjects.Text
  sprite: Phaser.GameObjects.Image
  marks: Phaser.GameObjects.Graphics
  height: number
  width: number
  kind: 'self' | 'other' | MonsterView['kind']
  pose: string
  hitAt: number
  swingAt: number
  prior?: Point
}

interface GroundIcon {
  object: Phaser.GameObjects.Container
  image: Phaser.GameObjects.Image
}

interface Frame {
  receivedAt: number
  actors: Map<string, Actor>
  state: State
}

const INTERPOLATION_MS = 130
const FONT = '"Noto Sans CJK KR", "Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif'
const formHeights = { slime: 28, boar: 49, skeleton: 55, wolf: 43, guardian: 59, archer: 55, fireMage: 61, blackKnight: 70 }
const actorHeights = {
  self: 56, other: 56, skeletonSoldier: 55, skeletonKnight: 65, darkCaster: 61, poisonToad: 27,
  mossling: 31, caveBat: 40, silkSpider: 22, stoneBear: 58, thornback: 53, cinderKnight: 77,
  scarecrow: 62, forest_wolf: 44, goblin_slinger: 45, zombie: 54, skeleton_archer: 56,
  imp: 33, floating_tome: 37, enchanted_armor: 62, manor_witch: 64, shield_trooper: 61, bandit_blade: 52, bandit_slinger: 52, bandit_chief: 63, spear_trooper: 59, rebel_archer: 58, treant_root: 34,
  tiller_machine: 72, treant: 80, necromancer: 80,
}
const actorWidths = {
  self: 19, other: 19, skeletonSoldier: 19, skeletonKnight: 23, darkCaster: 18, poisonToad: 22,
  mossling: 19, caveBat: 23, silkSpider: 20, stoneBear: 27, thornback: 23, cinderKnight: 28,
  scarecrow: 22, forest_wolf: 24, goblin_slinger: 18, zombie: 19, skeleton_archer: 20,
  imp: 18, floating_tome: 22, enchanted_armor: 25, manor_witch: 26, shield_trooper: 24, bandit_blade: 22, bandit_slinger: 20, bandit_chief: 25, spear_trooper: 22, rebel_archer: 20, treant_root: 18,
  tiller_machine: 34, treant: 34, necromancer: 30,
}
const merchantPoint = project(MERCHANT)

function monsterView(actor: Actor): actor is MonsterView {
  return 'kind' in actor
}

export class Renderer extends Phaser.Scene {
  private figures = new Map<string, Figure>()
  private groundIcons = new Map<string, GroundIcon>()
  private frames: Frame[] = []
  private effects: { showAt: number; event: GameEvent }[] = []
  private ownId?: string
  private aim?: { id: string; type: 'attack' | 'pickup' }
  private marker?: { point: Point; at: number }
  private groundWalk = new GroundWalk()
  private pointer?: { id: number; x: number; y: number }
  private markerArt!: Phaser.GameObjects.Graphics
  private map: MapId = FIELD_MAP
  private terrainKeys: string[] = []
  private scenery: Phaser.GameObjects.GameObject[] = []
  private effectArt = new Set<Phaser.GameObjects.GameObject>()
  private miniBase!: HTMLCanvasElement
  private baseZoom = 1
  private autoAim = false

  constructor(private minimap: HTMLCanvasElement, private onInput: (intent: MapInput, tile: Point) => void,
      private canSteer: () => boolean) {
    super('field')
  }

  create() {
    for (const icon of ICONS) {
      const texture = canvas(32, 32)
      drawIcon(texture, icon)
      this.textures.addCanvas(icon, texture)
    }
    this.textures.addCanvas('merchant', drawActor('merchant', 2))
    this.drawMap(FIELD_MAP)

    this.markerArt = this.add.graphics().setDepth(-1001)
    const resize = () => {
      const { width, height } = this.scale.gameSize
      this.baseZoom = width < 600 ? 1 : height < 520 ? .95 : 1.22
      this.cameras.main.setZoom(this.baseZoom)
    }
    resize()
    this.scale.on(Phaser.Scale.Events.RESIZE, resize)
    this.bindPointer()
    const point = project(SPAWN)
    this.cameras.main.centerOn(point.x, point.y - 12)
  }

  private bindPointer() {
    const canvas = this.game.canvas
    const listeners = new AbortController()
    const options = { signal: listeners.signal }
    const position = (event: PointerEvent) => ({
      id: event.pointerId, x: this.scale.transformX(event.pageX), y: this.scale.transformY(event.pageY),
    })
    canvas.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0 || this.pointer) return
      event.preventDefault()
      this.stopWalking()
      const pointer = position(event)
      if (this.pointAt(pointer)) {
        this.pointer = pointer
        canvas.setPointerCapture(event.pointerId)
      }
    }, options)
    canvas.addEventListener('pointermove', event => {
      if (event.pointerId === this.pointer?.id) this.pointer = position(event)
    }, options)
    canvas.addEventListener('pointerup', event => {
      if (event.pointerId !== this.pointer?.id) return
      this.pointer = undefined
      this.groundWalk.release()
    }, options)
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === this.pointer?.id) this.stopWalking()
    }
    canvas.addEventListener('pointercancel', cancel, options)
    canvas.addEventListener('lostpointercapture', cancel, options)
    canvas.addEventListener('contextmenu', event => event.preventDefault(), options)
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stopWalking() }, options)
    window.addEventListener('blur', () => this.stopWalking(), options)
    document.addEventListener('pointerdown', event => {
      if (event.target !== canvas) this.stopWalking()
    }, { ...options, capture: true })
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => listeners.abort())
  }

  stopWalking() {
    const id = this.pointer?.id
    this.pointer = undefined
    if (id !== undefined && this.game.canvas.hasPointerCapture(id)) this.game.canvas.releasePointerCapture(id)
    this.groundWalk.cancel()
  }

  private updateGround(now: number) {
    let tile: Point | undefined
    if (this.pointer) {
      const { x, y } = this.cameras.main.getWorldPoint(this.pointer.x, this.pointer.y)
      const cursor = unproject(x, y)
      if (getTile(cursor, this.map)) {
        tile = cursor
        this.marker = { point: tile, at: now }
      }
    }
    const goal = this.groundWalk.sample(now, tile)
    if (goal) this.onInput({ type: 'move', ...goal }, goal)
  }

  private drawMap(map: MapId) {
    const previous = this.map
    this.map = map
    for (const object of this.scenery) object.destroy()
    this.scenery = []
    if (previous !== map) {
      for (const key of this.terrainKeys) if (this.textures.exists(key)) this.textures.remove(key)
      this.terrainKeys = []
    }
    const { size, exits } = MAPS[map]
    const chunks = drawTerrainChunks(map)
    for (const [index, chunk] of chunks.entries()) {
      const terrainKey = `terrain/${map}/${index}`
      if (!this.textures.exists(terrainKey)) this.textures.addCanvas(terrainKey, chunk.canvas)
      if (!this.terrainKeys.includes(terrainKey)) this.terrainKeys.push(terrainKey)
      this.scenery.push(this.add.image(chunk.x, chunk.y, terrainKey).setOrigin(0).setDepth(-3000))
    }
    this.cameras.main.setBackgroundColor(map === FIELD_MAP ? '#344330' : '#1c2120')

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const tile = getTile({ x, y }, map)!
        if (!tile.feature) continue
        const variant = tile.feature === 'shrine' ? Number(!tile.safe) : Math.floor(tileNoise(x, y, 4) * 3)
        const key = `${map}/${tile.feature}/${variant}`
        if (!this.textures.exists(key)) this.textures.addCanvas(key, drawFeature(tile.feature, variant, map))
        const point = project({ x, y })
        const object = this.add.image(point.x, point.y, key).setOrigin(.5, 107 / 132).setDepth(map === 'manor' ? -1500 + point.y / 10 : point.y)
        if (tile.feature === 'cedar') object.setScale(.86 + tileNoise(x, y, 9) * .26)
        this.scenery.push(object)
      }
    }
    if (map === FIELD_MAP) {
      this.scenery.push(this.add.image(merchantPoint.x, merchantPoint.y, 'merchant')
        .setOrigin(ACTOR_ORIGIN.x, ACTOR_ORIGIN.y).setDepth(merchantPoint.y + .2))
      this.mapLabel(merchantPoint, 67, MERCHANT.name)
    }
    for (const exit of exits) {
      this.mapLabel(project(exit.at), exit.feature === 'gate' ? 77 : exit.feature === 'manor' ? 82 : exit.feature === 'hideout' ? 56 : -19, exit.name)
    }
    this.miniBase = drawMinimapBase(this.minimap.width, this.minimap.height, map)
  }

  private mapLabel(point: Point, height: number, text: string) {
    this.scenery.push(this.add.text(point.x, point.y - height, text, {
      fontFamily: FONT, fontSize: '11px', fontStyle: 'bold', color: '#edce8b',
      stroke: '#222821', strokeThickness: 3, resolution: 2,
    }).setOrigin(.5, 1).setDepth(point.y + .2))
  }

  identify(id?: string) {
    this.ownId = id
    this.resetView()
    if (this.map !== FIELD_MAP) this.drawMap(FIELD_MAP)
    const point = project(SPAWN)
    this.cameras.main?.centerOn(point.x, point.y - 12)
  }

  private resetView() {
    this.stopWalking()
    this.frames = []
    this.effects = []
    this.aim = undefined
    this.autoAim = false
    this.marker = undefined
    for (const figure of this.figures.values()) figure.object.destroy()
    for (const icon of this.groundIcons.values()) icon.object.destroy()
    for (const object of this.effectArt) {
      this.tweens.killTweensOf(object)
      object.destroy()
    }
    this.figures.clear()
    this.groundIcons.clear()
    this.effectArt.clear()
  }

  receive(state: State) {
    if (state.map !== this.map) {
      this.resetView()
      this.drawMap(state.map)
    }
    const receivedAt = performance.now()
    this.frames.push({ state, receivedAt, actors: new Map(
      [...state.players, ...state.monsters].map(actor => [actor.id, actor]),
    ) })
    if (this.frames.length > 12) this.frames.shift()
    if (this.autoAim || state.self.auto.action) {
      this.aim = state.self.auto.target ? { type: 'attack', id: state.self.auto.target } : undefined
      this.autoAim = !!state.self.auto.action
    }
    if (this.aim?.type === 'attack' && !state.monsters.some(monster => monster.id === this.aim?.id)) this.aim = undefined
    if (this.aim?.type === 'pickup' && !state.drops.some(drop => drop.id === this.aim?.id)) this.aim = undefined
    for (const event of state.events) this.effects.push({ showAt: receivedAt + INTERPOLATION_MS, event })
    this.drawMinimap(state)
  }

  update() {
    const now = performance.now()
    const timeline = now - INTERPOLATION_MS
    while (this.frames.length > 1 && this.frames[1].receivedAt <= timeline) this.frames.shift()
    const [frame, successor] = this.frames
    if (!frame) {
      this.markerArt.clear()
      return
    }
    const blend = successor
      ? Phaser.Math.Clamp((timeline - frame.receivedAt) / (successor.receivedAt - frame.receivedAt), 0, 1) : 0

    for (const [id, figure] of this.figures) {
      if (!frame.actors.has(id)) {
        figure.object.destroy()
        this.figures.delete(id)
      }
    }

    for (const [id, actor] of frame.actors) {
      const next = successor?.actors.get(id)
      const teleported = next && Math.max(Math.abs(next.x - actor.x), Math.abs(next.y - actor.y)) > 1.5
      const point = project(next && !teleported ? {
        x: Phaser.Math.Linear(actor.x, next.x, blend),
        y: Phaser.Math.Linear(actor.y, next.y, blend),
      } : actor)
      const figure = this.figures.get(id) ?? this.newFigure(actor)
      this.updateFigure(actor, figure, point, now)
      if (id === this.ownId) this.followPlayer(point, actor, frame.state)
    }

    this.arrangeLabels()
    this.updateDrops(frame.state.drops, now)
    this.updateGround(now)
    this.drawMarker(now)
    while (this.effects[0]?.showAt <= now) this.playEffect(this.effects.shift()!.event, now)
  }

  private followPlayer(point: Point, actor: Actor, state: State) {
    const camera = this.cameras.main
    if (state.map === 'manor' && inWitchRoom(actor) && camera.width < 600) {
      const images = state.monsters.filter(m => m.warning?.pattern === 'witch_split')
      if (images.length) {
        const points = [point, ...images.map(m => project(m))]
        const xs = points.map(p => p.x), ys = points.map(p => p.y)
        const left = Math.min(...xs) - 34, right = Math.max(...xs) + 34
        const top = Math.min(...ys) - 90, bottom = Math.max(...ys) + 20
        camera.setZoom(Math.min(this.baseZoom, camera.width / (right - left), camera.height * .7 / (bottom - top)))
        camera.centerOn((left + right) / 2, (top + bottom) / 2)
        return
      }
    }
    if (camera.zoom !== this.baseZoom) camera.setZoom(this.baseZoom)
    camera.centerOn(point.x, point.y - 16)
  }

  private actorTexture(kind: Figure['kind'], actor: Actor) {
    const outfit = monsterView(actor) ? undefined : actor
    const key = outfit?.morph ? `form/${outfit.morph}/${actor.direction}` : `${outfit?.job ?? ''}/${kind}/${actor.direction}/${outfit?.weapon ?? ''}/${outfit?.shield ?? ''}/${outfit?.orb ?? ''}/${outfit?.reflectShield ?? ''}/${outfit?.armored ?? ''}/${outfit?.manorPieces ?? ''}/${outfit?.helm ?? ''}/${outfit?.glow ?? ''}/${Number(!!outfit?.trophySlots?.weapon)}${Number(!!outfit?.trophySlots?.armor)}${Number(!!outfit?.trophySlots?.helm)}/${monsterView(actor) ? this.map : ''}`
    if (!this.textures.exists(key)) this.textures.addCanvas(key, drawActor(kind, actor.direction, outfit, this.map))
    return key
  }

  private newFigure(actor: Actor) {
    const kind = monsterView(actor) ? actor.kind : actor.id === this.ownId ? 'self' : 'other'
    const shape = monsterView(actor) ? MONSTERS[actor.kind].shape : actor.id === this.ownId ? 'self' : 'other'
    const drawnBoss = monsterView(actor) && (isDungeonBoss(actor.kind) || (isFieldBoss(actor.kind) && actor.kind !== 'cinderKnight'))
      ? actor.kind as DrawnBoss : undefined
    const bossMob = monsterView(actor) && isBoss(actor.kind)
    const scale = monsterView(actor) && isDungeonBoss(actor.kind) ? 1.24 : bossMob ? 1.16 : 1
    const height = (drawnBoss ? bossHeights[drawnBoss] : actorHeights[shape]) * scale
    const pose = this.actorTexture(kind, actor)
    const sprite = this.add.image(0, 0, pose).setOrigin(ACTOR_ORIGIN.x, ACTOR_ORIGIN.y).setScale(scale)
    const label = this.add.text(0, -height - 11, '', {
      fontFamily: FONT, fontSize: bossMob ? '13px' : '11px', fontStyle: 'bold',
      color: kind === 'self' ? '#f2d994' : kind === 'other' ? '#ddc2eb' : bossMob ? '#ffe29c' : '#e7d5af',
      stroke: '#222821', strokeThickness: 3, resolution: 2, padding: { x: 2, y: 1 },
    }).setOrigin(.5, 1)
    label.setText(monsterView(actor) ? (actor.size === 'small' ? '▴ ' : '◆ ') + monsterName(actor.kind, this.map) : actor.name)
    const marks = this.add.graphics()
    const object = this.add.container(0, 0, [marks, sprite, label])
    const figure: Figure = {
      object, label, sprite, marks, height, width: (drawnBoss ? 36 : actorWidths[shape]) * scale, kind, pose, hitAt: -1000, swingAt: -1000,
    }
    this.figures.set(actor.id, figure)
    return figure
  }

  private arrangeLabels() {
    const own = this.figures.get(this.ownId ?? '')?.object
    if (!own) return
    const figures = [...this.figures.values()].sort((a, b) =>
      Phaser.Math.Distance.Squared(a.object.x, a.object.y, own.x, own.y) - Phaser.Math.Distance.Squared(b.object.x, b.object.y, own.x, own.y)
      || Number(b.kind === 'self') - Number(a.kind === 'self'))
    const placed: Phaser.Geom.Rectangle[] = []
    for (const { object, label, height } of figures) {
      const rect = new Phaser.Geom.Rectangle(object.x - label.width / 2 - 2, object.y - height - 11 - label.height,
        label.width + 4, label.height + 2)
      let rows = 0
      while (rows < 3 && placed.some(other => Phaser.Geom.Intersects.RectangleToRectangle(rect, other))) {
        rect.y -= rect.height
        rows++
      }
      label.setVisible(rows < 3)
      if (label.visible) {
        label.setY(rect.y + label.height - object.y)
        placed.push(rect)
      }
    }
  }

  private updateFigure(actor: Actor, figure: Figure, point: Point, now: number) {
    const { object, sprite, marks, kind } = figure
    if (!monsterView(actor)) {
      figure.height = actor.morph ? formHeights[actor.morph] : actorHeights.self
      figure.width = actor.morph ? 25 : actorWidths.self
    }
    const { height } = figure
    object.setPosition(point.x, point.y).setDepth(point.y + .4 + (kind === 'self' ? .01 : 0))
    const pose = this.actorTexture(kind, actor)
    if (figure.pose !== pose) {
      sprite.setTexture(pose)
      figure.pose = pose
    }
    const moving = figure.prior && Phaser.Math.Distance.BetweenPoints(point, figure.prior) > .04
    figure.prior = point
    const aim = directionVector(actor.direction)
    const swing = Math.max(0, 1 - (now - figure.swingAt) / 205)
    sprite.setPosition(aim.x * swing * 8, aim.y * swing * 6 + (moving ? -Math.abs(Math.sin(now / 71)) * 2.4 : 0))
    if (now - figure.hitAt < 135) sprite.setAlpha(.72)
    else sprite.setAlpha(1)

    marks.clear()
    if (!monsterView(actor)) {
      if (actor.morph) marks.lineStyle(2, kind === 'self' ? 0xf0cb81 : 0x96e4d1, .95).strokeEllipse(0, 2, 57, 19)
      if (actor.hasted) {
        marks.lineStyle(1.4, 0xa8d899, .6).strokeEllipse(0, 0, 42, 13)
        marks.fillStyle(0xc3edb0, .8).fillCircle(17 * Math.cos(now / 160), 5 * Math.sin(now / 160), 2)
      }
      if (actor.bloodRush) {
        const phase = now / 280
        marks.fillStyle(0xc02239, .22).fillEllipse(0, -16, 46, 55)
        marks.lineStyle(2, 0xf7535d, .85).strokeEllipse(0, 0, 47, 15)
        for (let i = 0; i < 3; i++) {
          const angle = phase + i * Math.PI * 2 / 3
          marks.fillStyle(0xff6268, .8).fillCircle(20 * Math.cos(angle), -22 + 15 * Math.sin(angle), 2)
        }
      }
      if (actor.ward) marks.lineStyle(2, 0xf2bb76, .7).strokeEllipse(0, -18, 42, 52)
      if (actor.casting) {
        const pulse = 3 * Math.sin(now / 80)
        marks.lineStyle(2, 0xa2e5d0, .9).strokeEllipse(0, 0, 56 + pulse, 20 + pulse)
        marks.lineStyle(1, 0xcce9bd, .75).strokeEllipse(0, -20 - pulse, 35, 12)
      }
      if (actor.stunned) {
        marks.lineStyle(2.5, 0xff9459, .9).strokeEllipse(0, 1, 46, 16)
        for (let i = 0; i < 3; i++) {
          const a = now / 200 + i * 2.09
          const sx = Math.cos(a) * 16, sy = -height - 4 + Math.sin(a) * 5
          marks.fillStyle(0xffdb68, 1).fillPoints([{ x: sx, y: sy - 5 }, { x: sx + 2, y: sy - 1 },
            { x: sx + 5, y: sy }, { x: sx + 1, y: sy + 1 }, { x: sx, y: sy + 5 }, { x: sx - 2, y: sy + 1 },
            { x: sx - 5, y: sy }, { x: sx - 1, y: sy - 1 }], true)
        }
      }
    }
    if (monsterView(actor) && actor.warning) {
      const { at, radius, pattern, tiles } = actor.warning
      const color = pattern === 'root_heal' ? 0x72e388
        : pattern === 'necro_aoe' ? 0xe06eff
        : pattern === 'shield_bash' ? 0xff5a5a
        : pattern === 'summon' || pattern === 'blink' || pattern === 'necro_ritual' ? 0xd59af5
        : 0xff8c55
      if (tiles?.length) {
        const pulse = 0.22 + 0.12 * Math.sin(now / 90)
        for (const tile of tiles) {
          const c = project(tile)
          const tx = c.x - point.x, ty = c.y - point.y
          const pts = [
            { x: tx, y: ty - HALF_H * .88 }, { x: tx + HALF_W * .88, y: ty },
            { x: tx, y: ty + HALF_H * .88 }, { x: tx - HALF_W * .88, y: ty },
          ]
          marks.fillStyle(color, pulse).fillPoints(pts, true)
          marks.lineStyle(2.5, color, .95).strokePoints(pts, true)
        }
      } else {
        const center = project(at)
        const x = center.x - point.x, y = center.y - point.y
        const w = radius * 2 * Math.SQRT2 * HALF_W, h = radius * 2 * Math.SQRT2 * HALF_H
        marks.fillStyle(color, .18).fillEllipse(x, y, w, h)
        marks.lineStyle(3, color, .9).strokeEllipse(x, y, w, h, 64)
        marks.lineStyle(1, color, .75).strokeEllipse(x, y, w - 7, h - 4, 64)
      }
    }
    if (kind === 'floating_tome') {
      const phase = now / 260 + actor.x
      sprite.y -= 4 + Math.sin(phase)*3
      const flap = 5 + Math.sin(phase*1.5)*4
      marks.lineStyle(2,0xffe8bd,.95).lineBetween(-15,sprite.y-24,0,sprite.y-24-flap)
      marks.lineBetween(0,sprite.y-24-flap,10,sprite.y-23)
    }
    if (monsterView(actor) && kind === 'manor_witch' && !actor.shadowless) {
      marks.fillStyle(0x160f23,.94).fillEllipse(0,2,55,16)
      marks.lineStyle(2,0xc4a9d2,.88).strokeEllipse(0,2,55,16)
    }
    if (monsterView(actor) && actor.healing) {
      const pulse = 4 * Math.sin(now / 140)
      marks.lineStyle(2.5, 0x78eb91, .88).strokeEllipse(0, 1, 74 + pulse, 25 + pulse * .35)
    }
    if (monsterView(actor) && actor.enraged) marks.lineStyle(3, 0xff685b, .8).strokeEllipse(0, 1, 76, 24)
    if (monsterView(actor) && actor.stunned) {
      for (let i = 0; i < 3; i++) {
        const a = now / 230 + i * 2.09
        const x = Math.cos(a) * 17, y = -height - 4 + Math.sin(a) * 5
        marks.fillStyle(0xffdb88, 1).fillPoints([{ x, y: y - 5 }, { x: x + 2, y: y - 1 },
          { x: x + 5, y }, { x: x + 1, y: y + 1 }, { x, y: y + 5 }, { x: x - 2, y: y + 1 },
          { x: x - 5, y }, { x: x - 1, y: y - 1 }], true)
      }
    }
    if (monsterView(actor) && actor.slowed) marks.lineStyle(2, 0x8dd4cb, .8).strokeEllipse(0, -5, 34, 12)
    const selected = this.aim?.id === actor.id
    if (kind === 'self' || selected) {
      const color = kind === 'self' ? 0xf0cb81 : 0xdb785e
      marks.lineStyle(1, color, .9).strokeEllipse(0, 1, figure.width * 2 + 11, 16)
      marks.fillStyle(color, 1)
      marks.fillTriangle(aim.x * 28, aim.y * 9 + 2, aim.x * 18 - aim.y * 3,
        aim.y * 5 + aim.x * 3 + 2, aim.x * 18 + aim.y * 3, aim.y * 5 - aim.x * 3 + 2)
    }
    const width = monsterView(actor) && isBoss(actor.kind) ? 48 : 32
    const top = -height - 9
    marks.fillStyle(0x25251e, 1).fillRect(-width / 2 - 1, top, width + 2, 5)
    marks.fillStyle(0x4c3c30, 1).fillRect(-width / 2, top + 1, width, 3)
    marks.fillStyle(monsterView(actor) ? 0xc46e53 : 0x9eb972, 1)
      .fillRect(-width / 2, top + 1, width * actor.hp / actor.maxHp, 3)
  }

  private updateDrops(drops: DropView[], now: number) {
    const ids = new Set(drops.map(drop => drop.id))
    for (const [id, icon] of this.groundIcons) {
      if (!ids.has(id)) {
        icon.object.destroy()
        this.groundIcons.delete(id)
      }
    }
    for (const drop of drops) {
      const point = project(drop)
      let icon = this.groundIcons.get(drop.id)
      if (!icon) {
        const shadow = this.add.ellipse(0, 1, 23, 8, 0x272219, .75).setStrokeStyle(1, 0xd6ad66, .6)
        const image = this.add.image(0, -7, drop.kind === 'gold' ? 'gold' : itemIcon(drop.item)).setScale(.85)
        const { x, y } = dropOffset(drop)
        const object = this.add.container(point.x + x, point.y + y, [shadow, image])
        object.setDepth(1200 + point.y / MAPS[this.map].size)
        icon = { object, image }
        this.groundIcons.set(drop.id, icon)
      }
      icon.image.setY(-7 + Math.sin(now / 260) * 2)
    }
  }

  private drawMarker(now: number) {
    this.markerArt.clear()
    if (!this.marker) return
    const { point, at } = this.marker
    const age = now - at
    if (age > 1350) return
    const { x, y } = project(point)
    this.markerArt.lineStyle(1.5, 0xefcd8c, .86 * (1 - age / 1350))
      .strokePoints([
        { x, y: y - HALF_H * .7 }, { x: x + HALF_W * .7, y }, { x, y: y + HALF_H * .7 }, { x: x - HALF_W * .7, y },
      ], true)
  }

  private pointAt(pointer: Point) {
    if (!this.ownId || this.frames.length === 0) return
    const point = this.cameras.main.getWorldPoint(pointer.x, pointer.y)
    const tile = unproject(point.x, point.y)
    this.autoAim = false
    const exit = MAPS[this.map].exits.find(({ at, feature }) => {
      const portal = project(at)
      const gate = feature === 'gate'
      return Math.abs(portal.x - point.x) <= (gate ? 34 : 27) && point.y >= portal.y - (gate ? 82 : feature === 'manor' ? 84 : feature === 'hideout' ? 60 : 42)
        && point.y <= portal.y + 8
    })
    if (exit) {
      this.aim = undefined
      this.marker = { point: exit.at, at: performance.now() }
      this.onInput({ type: 'move', ...exit.at }, tile)
      return
    }
    const choices = [
      ...[...this.figures].filter(([, figure]) => figure.kind !== 'self' && figure.kind !== 'other')
        .filter(([, { object, width, height }]) => Math.abs(object.x - point.x) <= width + 4
          && point.y >= object.y - height - 16 && point.y <= object.y + 8)
        .map(([id, { object }]) => ({ id, depth: object.depth, type: 'attack' as const })),
      ...[...this.groundIcons].filter(([, { object }]) => Math.abs(object.x - point.x) <= 13
        && point.y >= object.y - 19 && point.y <= object.y + 7)
        .map(([id, { object }]) => ({ id, depth: object.depth, type: 'pickup' as const })),
    ]
    const nearest = choices.sort((a, b) => b.depth - a.depth)[0]
    if (nearest) {
      this.aim = { id: nearest.id, type: nearest.type }
      this.marker = undefined
      this.onInput(this.aim, tile)
    } else if (this.map === FIELD_MAP && Math.abs(merchantPoint.x - point.x) <= 24
      && point.y >= merchantPoint.y - 82 && point.y <= merchantPoint.y + 8) {
      this.aim = undefined
      this.marker = undefined
      this.onInput({ type: 'shopOpen' }, tile)
    } else {
      if (!getTile(tile, this.map)) return
      this.aim = undefined
      this.marker = { point: tile, at: performance.now() }
      if (this.canSteer()) {
        this.groundWalk.press(tile)
        this.updateGround(performance.now())
        return true
      }
      this.onInput({ type: 'move', ...tile }, tile)
    }
  }

  private playEffect(event: GameEvent, now: number) {
    if (event.kind === 'notice' || event.kind === 'rushHp') return
    const figure = this.figures.get(event.target)
    const point = project(event.at)
    if (event.kind === 'bossCast') {
      if (event.pattern === 'knife_fan') this.throwKnives(event.at)
      if (event.pattern === 'volley' || event.pattern === 'blink') {
        this.drawSkill({ ...event, kind: 'skill', skill: event.pattern === 'blink' ? 'hemStep' : 'bolt', caster: event.target })
      }
      const tint = event.pattern === 'root_heal' ? 0x7ef095
        : event.pattern === 'necro_aoe' || event.pattern === 'necro_ritual' ? 0xd980ff
        : event.pattern === 'shield_bash' ? 0xff6e63
        : 0xffbb7a
      const flash = this.add.ellipse(point.x, point.y, event.pattern === 'necro_aoe' ? 140 : 85,
        event.pattern === 'necro_aoe' ? 68 : 40, tint, .48).setDepth(1999)
      this.effectArt.add(flash)
      this.tweens.add({ targets: flash, scale: 1.8, alpha: 0, duration: 420, onComplete: () => this.finishEffect(flash) })
      return
    }
    if (event.kind === 'revive') {
      const pillar = this.add.ellipse(point.x, point.y - 38, 28, 92, 0xb8f6ff, .82).setDepth(2000)
      const ring = this.add.ellipse(point.x, point.y, 44, 18).setStrokeStyle(3, 0xffe48c, .95).setDepth(2000)
      this.effectArt.add(pillar)
      this.effectArt.add(ring)
      this.tweens.add({ targets: pillar, scaleX: 2.2, scaleY: .35, alpha: 0, duration: 680, onComplete: () => this.finishEffect(pillar) })
      this.tweens.add({ targets: ring, scale: 2.4, alpha: 0, duration: 680, onComplete: () => this.finishEffect(ring) })
      const label = this.add.text(figure?.object.x ?? point.x, (figure?.object.y ?? point.y) - (figure?.height ?? 56) - 24,
        `부활! +${event.amount}`, {
          fontFamily: FONT, fontSize: '18px', fontStyle: 'bold', color: '#fff3a8',
          stroke: '#24343a', strokeThickness: 4, resolution: 2,
        }).setOrigin(.5, 1).setDepth(2002)
      this.effectArt.add(label)
      this.tweens.add({ targets: label, y: label.y - 34, alpha: 0, duration: 1100, ease: 'Sine.easeIn',
        onComplete: () => this.finishEffect(label) })
      return
    }
    if (event.kind === 'morph') {
      for (const [dx, dy] of [[-14, -12], [12, -17], [-5, -31], [4, -3]]) {
        const puff = this.add.ellipse(point.x + dx, point.y + dy, 23, 16, 0xc9efda, .72).setDepth(2000)
        this.effectArt.add(puff)
        this.tweens.add({ targets: puff, y: puff.y - 21, scale: 1.6, alpha: 0, duration: 550,
          onComplete: () => this.finishEffect(puff) })
      }
      return
    }
    if (event.kind === 'skill') {
      this.drawSkill(event)
      return
    }
    if (event.kind === 'hit') {
      const attacker = this.figures.get(event.attacker)
      if (attacker) attacker.swingAt = now
      if (figure && event.damage) figure.hitAt = now
    }
    if (event.kind === 'death' || event.kind === 'respawn' || event.kind === 'return') {
      const ring = this.add.ellipse(point.x, point.y, 28, 11)
        .setStrokeStyle(2, event.kind === 'death' ? 0xd68a62 : event.kind === 'return' ? 0xabe4d0 : 0xf4d494, .9).setDepth(2000)
      this.effectArt.add(ring)
      this.tweens.add({ targets: ring, scale: 2.2, alpha: 0, duration: 540, onComplete: () => this.finishEffect(ring) })
      return
    }
    const text = event.kind === 'hit'
      ? (event.blocked ? '막기'
        : event.reflect ? '반사 ' + event.damage
        : event.damage ? String(event.damage) + (event.critical ? '!' : event.reduced ? ' (방패)' : '')
        : '빗나감')
      : event.kind === 'heal' ? '+' + event.amount : event.kind === 'enhance' ? (event.success ? '강화 성공' : event.retained ? '보호 · 단계 유지' : '장비 소멸') : '레벨 상승'
    const color = event.kind === 'heal' ? '#c3de9f' : event.kind === 'level' ? '#ffe0a0'
      : event.kind === 'enhance' ? (event.success ? '#fbe098' : '#ffa68e')
      : event.reflect ? '#9ceeff' : event.reduced ? '#a9c5db'
      : event.critical ? '#ffbd42' : event.poison ? '#b1e977' : event.target === this.ownId ? '#ffa68e' : event.damage ? '#ffe6b1' : '#d9d9c5'
    const label = this.add.text(figure?.object.x ?? point.x, (figure?.object.y ?? point.y) - (figure?.height ?? 40) - 23, text, {
      fontFamily: FONT, fontSize: event.kind === 'hit' && event.damage ? (event.critical ? '32px' : event.reflect || event.reduced ? '17px' : '22px') : '12px', fontStyle: 'bold',
      color, stroke: '#282019', strokeThickness: 3, resolution: 2,
    }).setOrigin(.5, 1).setDepth(2001)
    if (this.map === 'hideout' || this.map === 'manor') {
      // Leave the whole rising number clear of the stacked names in a crowded pack.
      const bounds = label.getBounds()
      bounds.y -= 29
      bounds.height += 29
      const occupied = [...this.figures.values()].filter(f => f.label.visible).map(f => f.label.getBounds())
      for (const effect of this.effectArt) {
        if (effect instanceof Phaser.GameObjects.Text) occupied.push(effect.getBounds())
      }
      for (const other of occupied.sort((a,b) => b.bottom - a.bottom)) {
        if (Phaser.Geom.Intersects.RectangleToRectangle(bounds, other)) bounds.bottom = other.top - 2
      }
      label.y = bounds.bottom
    }
    this.effectArt.add(label)
    this.tweens.add({ targets: label, y: label.y - 29, alpha: 0, duration: 860, ease: 'Sine.easeIn',
      onComplete: () => this.finishEffect(label) })
    if (event.kind === 'hit' && event.stun) {
      const stunLabel = this.add.text(figure?.object.x ?? point.x, (figure?.object.y ?? point.y) - (figure?.height ?? 40) - 46, '기절!', {
        fontFamily: FONT, fontSize: '18px', fontStyle: 'bold', color: '#ffd966', stroke: '#3a1f16', strokeThickness: 4, resolution: 2,
      }).setOrigin(.5, 1).setDepth(2002)
      this.effectArt.add(stunLabel)
      this.tweens.add({ targets: stunLabel, y: stunLabel.y - 24, alpha: 0, duration: 950, ease: 'Sine.easeIn',
        onComplete: () => this.finishEffect(stunLabel) })
    }
  }

  private drawSkill(event: Extract<GameEvent, { kind: 'skill' }>) {
    const start = project(event.from), end = project(event.at)
    const spec = isSkill(event.skill) ? SKILLS[event.skill] : undefined
    const effect = spec?.effect
    const color = effect?.kind === 'rush' ? 0xff5059 : event.skill === 'darkBolt' ? 0xbf91ef : spec?.job === 'keeper' ? 0xffb76c : 0x8ee6da
    const ring = (p: Point, width: number, height: number) => {
      const object = this.add.ellipse(p.x, p.y - 4, width, height, color, .12)
        .setStrokeStyle(2, color, .95).setDepth(1999)
      this.effectArt.add(object)
      this.tweens.add({ targets: object, scale: 1.65, alpha: 0, duration: 620, onComplete: () => this.finishEffect(object) })
    }
    if (effect?.kind === 'wave') {
      ring(end, effect.radius * 62, effect.radius * 30)
      ring(end, effect.radius * 38, effect.radius * 18)
    } else if (effect?.kind === 'blink') {
      for (const p of [start, end]) {
        ring(p, 40, 17)
        const light = this.add.ellipse(p.x, p.y - 32, 12, 77, 0xd7ffef, .88).setDepth(2000)
        this.effectArt.add(light)
        this.tweens.add({ targets: light, scaleX: 2, scaleY: .25, alpha: 0, duration: 440, onComplete: () => this.finishEffect(light) })
      }
    } else if (effect?.kind === 'haste' || effect?.kind === 'heal' || effect?.kind === 'ward' || effect?.kind === 'regen' || effect?.kind === 'rush') {
      ring(end, 38, 15)
      ring({ x: end.x, y: end.y - 20 }, 30, 11)
    } else {
      const bolt = this.add.graphics().setPosition(start.x, start.y - 28).setDepth(2000)
      bolt.setRotation(Math.atan2(end.y - start.y + 10, end.x - start.x))
      if (event.skill === 'arrow') {
        bolt.lineStyle(2, 0xd8b379).lineBetween(-21, 0, 2, 0)
        bolt.fillStyle(0xd9e8cc).fillTriangle(5, 0, -1, -3, -1, 3)
      } else if (event.skill === 'stone') {
        bolt.fillStyle(0x9a9386, .45).fillTriangle(-18, 0, 0, -4, 0, 4)
        bolt.fillStyle(0x888175, 1).fillCircle(0, 0, 5)
        bolt.fillStyle(0xbeb7a7, 1).fillCircle(-1.5, -1.5, 2)
      } else {
        bolt.fillStyle(color, .35).fillTriangle(-32, 0, 2, -6, 2, 6)
        bolt.fillStyle(color, 1).fillEllipse(0, 0, 16, 8)
        bolt.fillStyle(0xfff1c9, 1).fillEllipse(3, 0, 8, 4)
      }
      this.effectArt.add(bolt)
      this.tweens.add({ targets: bolt, x: end.x, y: end.y - 18, duration: 270, onComplete: () => this.finishEffect(bolt) })
    }
  }

  private throwKnives(at: Point) {
    const start = project(at), count = 12
    for (let i = 0; i < count; i++) {
      const angle = i / count * Math.PI * 2
      const end = project({ x: at.x + Math.cos(angle) * RULES.bandit_knives_radius, y: at.y + Math.sin(angle) * RULES.bandit_knives_radius })
      const knife = this.add.graphics().setPosition(start.x, start.y - 26).setDepth(2000)
      knife.setRotation(Math.atan2(end.y - start.y, end.x - start.x))
      knife.fillStyle(0xfff1c9, .3).fillTriangle(-26, 0, -4, -3, -4, 3)
      knife.fillStyle(0x6d4a32, 1).fillRect(-9, -2, 7, 4)
      knife.fillStyle(0xe3ebee, 1).fillTriangle(-2, -3.5, 13, 0, -2, 3.5)
      this.effectArt.add(knife)
      this.tweens.add({ targets: knife, x: end.x, y: end.y - 10, duration: 230, onComplete: () => this.finishEffect(knife) })
    }
  }

  private finishEffect(object: Phaser.GameObjects.GameObject) {
    this.effectArt.delete(object)
    object.destroy()
  }

  private drawMinimap(state: State) {
    const { width, height } = this.minimap
    const pen = this.minimap.getContext('2d')!
    pen.drawImage(this.miniBase, 0, 0)
    if (this.map === FIELD_MAP) {
      const merchant = minimapPoint(MERCHANT, width, height, this.map)
      pen.fillStyle = '#d1a76a'
      pen.fillRect(merchant.x - 2, merchant.y - 2, 4, 4)
    }
    for (const monster of state.monsters) {
      const { x, y } = minimapPoint(monster, width, height, this.map)
      const size = isBoss(monster.kind) ? 4 : 2
      pen.fillStyle = '#c77a59'
      pen.fillRect(x - size / 2, y - size / 2, size, size)
    }
    for (const player of state.players) {
      const { x, y } = minimapPoint(player, width, height, this.map)
      const own = player.id === this.ownId
      pen.fillStyle = own ? '#ffdf9b' : '#d5b4e2'
      pen.fillRect(x - 2, y - 2, 4, 4)
      if (own) {
        pen.strokeStyle = '#ffdf9b90'
        pen.strokeRect(x - 4.5, y - 4.5, 9, 9)
      }
    }
  }
}
