const fs = require('node:fs')
const path = require('node:path')
const { root, findMap } = require('./maps.cjs')
const parser = (name) => require('mdx-m3-viewer/dist/cjs/parsers/' + name).default

// Read the index and only the requested blocks of a local classic MPQ.
class Archive {
  constructor(name) {
    this.fd = fs.openSync(path.join(root, name), 'r')
    try {
      const h = new Uint32Array(this.read(0, 32).buffer)
      if (h[0] !== 0x1a51504d || (h[3] & 65535) !== 0) throw Error('需要经典版 MPQ 格式')
      const a = (this.archive = new (parser('mpq/archive'))())
      a.readonly = true
      a.sectorSize = 512 << (h[3] >>> 16)
      a.hashTable.load(this.read(h[4], h[6] * 16))
      a.blockTable.load(this.read(h[5], h[7] * 16))
    } catch (e) {
      this.close()
      throw e
    }
  }
  close() {
    fs.closeSync(this.fd)
  }
  read(offset, length) {
    if (length > 64 * 1024 * 1024) throw Error('资源块过大')
    const b = new Uint8Array(length)
    if (fs.readSync(this.fd, b, 0, length, offset) !== length) throw Error('资源包不完整')
    return b
  }
  get(name) {
    const a = this.archive,
      hash = a.hashTable.get(name)
    const block = hash && a.blockTable.entries[hash.blockIndex]
    if (!block) return
    const file = new (parser('mpq/file'))(a, hash, block, null, null)
    file.name = name
    file.nameResolved = true
    file.rawBuffer = this.read(block.offset, block.compressedSize)
    return file.bytes()
  }
}

function loadWorld(extra = false, mapId = 'tr') {
  const map = findMap(mapId)
  if (!map) throw Error('未知的比赛地图')
  const m = new (parser('w3x/map'))()
  m.load(new Uint8Array(fs.readFileSync(map.file)), true)
  const info = m.getMapInformation()
  const part = (type, name = 'war3map.' + type) => {
    const f = new (parser('w3x/' + type + '/file'))()
    f.load(m.get(name).arrayBuffer(), info.getBuildVersion())
    return f
  }
  const env = part('w3e'),
    pathing = part('wpm'),
    units = part('unitsdoo', 'war3mapUnits.doo').units
  // Use the first configured building for random placements so the preview stays stable.
  for (const unit of units) {
    if (unit.id === 'bDNR' && unit.randomFlag === 2)
      unit.id = unit.randomUnitTables.find((entry) => entry.chance > 0)?.id ?? unit.id
  }
  const doodads = part('doo').doodads
  const [stride, lines] = env.mapSize,
    cols = stride - 1,
    rows = lines - 1
  const [left, east, bottom, north] = info.cameraBoundsComplements
  const bounds = { left, right: cols - east, bottom, top: rows - north }
  const shadow = m.get('war3map.shd').bytes()
  if (
    cols <= 0 ||
    rows <= 0 ||
    pathing.size[0] !== cols * 4 ||
    pathing.size[1] !== rows * 4 ||
    shadow.length !== cols * rows * 16 ||
    bounds.right <= left ||
    bounds.top <= bottom ||
    units.filter((u) => u.id === 'sloc').length !== map.players
  )
    throw Error(map.title + ' 地形、寻路或出生点数据不匹配')
  const archives = []
  try {
    for (const name of ['War3x.mpq', 'War3.mpq']) archives.push(new Archive(name))
    // The tileset MPQ overrides the default cliffs, water and other shared art.
    const overrides = []
    for (const archive of archives) {
      const bytes = archive.get(env.tileset + '.mpq')
      if (bytes) {
        const pack = new (parser('mpq/archive'))()
        pack.load(bytes, true)
        overrides.push(pack)
      }
    }
    const get = (name, optional = false) => {
      const key = name.replaceAll('/', '\\')
      for (const pack of overrides) {
        const file = pack.get(key)
        if (file) return file.bytes()
      }
      for (const archive of archives) {
        const bytes = archive.get(key)
        if (bytes) return bytes
      }
      if (!optional) throw Error('缺少资源 ' + name)
    }
    const text = (name) => new TextDecoder().decode(get(name))
    const table = (name) => {
      const f = new (parser('slk/file'))()
      f.load(text(name + '.slk'))
      const [cols, ...rows] = f.rows
      return Object.fromEntries(
        rows
          .filter(Boolean)
          .map((row) => [row[0], Object.fromEntries(cols.map((k, i) => [k, row[i]]).filter(Boolean))]),
      )
    }
    const ui = table('Units/UnitUI'),
      balance = table('Units/UnitBalance'),
      data = table('Units/UnitData')
    const props = { ...table('Doodads/Doodads'), ...table('Units/DestructableData') }
    const tiles = table('TerrainArt/Terrain'),
      water = table('TerrainArt/Water')[env.tileset + 'Sha']
    const splats = table('Splats/UberSplatData')
    const misc = text('UI/MiscData.txt')
    const section = (name) =>
      Object.fromEntries(
        misc
          .split('[' + name + ']')[1]
          .split('[')[0]
          .split(/\r?\n/)
          .filter((line) => /^\w+=/.test(line))
          .map((line) => {
            const [key, values] = line.split('=')
            return [key, values.split(',').map(Number)]
          }),
      )
    const fog = section('FogOfWar'),
      camera = section('Camera'),
      zFog = section('TerrainZFog')
    const roster = extra ? ['ogru', 'ohun', 'oshm', 'hfoo'] : []
    const commands =
      text('Units/HumanUnitFunc.txt') +
      (extra ? '\n' + text('Units/OrcUnitFunc.txt') + '\n' + text('Units/OrcAbilityFunc.txt') : '')
    const field = (id, key) =>
      commands
        .split('[' + id + ']')[1]
        ?.split('[')[0]
        .match(new RegExp('^' + key + '=(.+)', 'mi'))?.[1]
        ?.trim()
    const textures = {},
      models = {},
      specs = {},
      icons = {}
    const texture = (key, file, optional = false) => {
      if (!textures[key]) {
        const bytes = get(file, optional)
        if (bytes) textures[key] = bytes.buffer
      }
      return key
    }
    const addModel = (key, file) => {
      if (models[key]) return
      const bytes = get(file.replace(/\.md[lx]$/i, '') + '.mdx')
      const mdx = new (parser('mdlx/model'))()
      mdx.load(bytes)
      for (const t of mdx.textures) if (t.path) texture(t.path, t.path.replace(/\.tga$/i, '.blp'), true)
      models[key] = bytes.buffer
    }
    // Legacy pathing masks are uncompressed BGR(A) TGAs with a bottom-left origin.
    const footprint = (file) => {
      if (!file?.toLowerCase().endsWith('.tga')) return { size: 0, mask: [] }
      const t = get(file),
        size = t[12] + 256 * t[13],
        maskRows = t[14] + 256 * t[15],
        stride = t[16] / 8
      if (t[2] !== 2 || ![3, 4].includes(stride)) throw Error('不支持的占地纹理 ' + file)
      const mask = new Uint8Array(size * maskRows)
      for (let i = 0; i < mask.length; i++) {
        const p = 18 + t[0] + stride * i
        mask[i] = (t[p] > 127 ? 8 : 0) | (t[p + 2] > 127 ? 2 : 0)
      }
      return { size, maskRows, mask }
    }
    const buildList = field('hpea', 'Builds').split(',')
    const ids = new Set([
      'hpea',
      'hfoo',
      'hkee',
      'hcas',
      ...roster,
      ...buildList,
      ...units.map((u) => u.id).filter((id) => id !== 'sloc'),
    ])
    for (const id of ids) {
      const row = ui[id],
        b = balance[id]
      const base = row.file.replace(/\.mdl$/i, '')
      const key = ['hkee', 'hcas'].includes(id) ? 'htow' : id
      addModel(key, base)
      const icon = field(id, 'Art')
      if (icon) icons[id] = texture(id, icon)
      const [col, r] = (field(id, 'Buttonpos') || '0,0').split(',').map(Number)
      const splat = splats[row.uberSplat]
      const baseTexture = splat
        ? texture(row.uberSplat, splat.Dir + '/' + splat.file + '.blp', true)
        : null
      if (row.buildingShadow && row.buildingShadow !== '_')
        texture(row.buildingShadow, 'ReplaceableTextures/Shadows/' + row.buildingShadow + '.blp', true)
      specs[id] = {
        shadowKey: row.buildingShadow,
        shadowWidth: Number(row.shadowW || 0) / 128,
        baseTexture,
        baseWidth: splat ? Number(splat.Scale) / 64 : 0,
        key,
        tint: [+row.red, +row.green, +row.blue],
        scale: +row.modelScale,
        selection: +row.scale,
        slot: r * 4 + col,
        needs: field(id, 'Requires')?.split(',') || [],
        gold: +b.goldcost || 0,
        wood: +b.lumbercost || 0,
        hp: +b.HP || 1,
        seconds: +b.bldtm || 1,
        food: +b.fmade || 0,
        speed: +b.spd || 0,
        ...footprint(data[id].pathTex),
      }
    }
    const smoothWeights = extra
      ? text('UI/WorldEditData.txt')
          .match(/^SmoothBrushWeightsNormal=(.+)/im)[1]
          .split(',')
          .map(Number)
      : []
    const fighters = {},
      spells = {},
      guard = {}
    if (extra) {
      const weapons = table('Units/UnitWeapons'),
        abilities = table('Units/AbilityData')
      const rules = text('Units/MiscGame.txt')
      const rule = (k) =>
        rules
          .match(new RegExp('^' + k + '=(.*)', 'im'))[1]
          .split(',')
          .map(Number)
      guard.start = rule('GuardDistance')[0] / 128
      guard.max = rule('MaxGuardDistance')[0] / 128
      guard.timeout = rule('GuardReturnTime')[0]
      for (const id of roster) {
        const b = balance[id],
          a = weapons[id]
        fighters[id] = {
          radius: +b.collision / 128,
          rank: +data[id].formation,
          turn: +data[id].turnRate,
          armor: +b.def,
          defense: ['small', 'medium', 'large', 'fort', 'normal', 'hero', 'divine', 'none'].indexOf(
            b.defType,
          ),
          armorFactor: rule('DefenseArmor')[0],
          multipliers: rule('DamageBonus' + a.atkType1),
          acquire: +a.acquire / 128,
          range: +a.rangeN1 / 128,
          cooldown: +a.cool1,
          windup: +a.dmgpt1,
          recovery: +a.backSw1,
          dice: +a.dice1,
          sides: +a.sides1,
          bonus: +a.dmgplus1,
          missile: (+field(id, 'Missilespeed') || 0) / 128,
          cast: +a.castpt || 0,
          mana: +b.manaN || 0,
        }
      }
      for (const [key, id] of Object.entries({ q: 'AOcl', w: 'AOhw', e: 'AOws' })) {
        const a = abilities[id]
        spells[key] = {
          id,
          cost: +a.Cost1,
          cooldown: +a.Cool1,
          range: +a.Rng1 / 128 || 0,
          area: +a.Area1 / 128,
          power: +a.DataA1,
          count: +a.DataB1 || 1,
          decay: +a.DataC1 || 0,
          stun: +a.Dur1 || 0,
          order: field(id, 'Order'),
        }
        texture(id, field(id, 'Art'))
      }
      for (const id of ['Attack', 'HoldPosition'])
        texture(id, 'ReplaceableTextures/CommandButtons/BTN' + id + '.blp')
    }
    const pos = (o) => ({
      z: o.location[2] / 128,
      x: (o.location[0] - env.centerOffset[0]) / 128,
      y: (o.location[1] - env.centerOffset[1]) / 128,
      angle: o.angle,
      id: o.id,
    })
    const objects = doodads.map((o) => {
      const p = props[o.id],
        variant = +p.numVar > 1 ? o.variation : '',
        key = o.id + variant
      addModel(key, p.file + variant)
      if (!specs[o.id]) {
        const tree = p.targType === 'tree'
        specs[o.id] = {
          ...footprint(p.pathTex),
          hp: +p.HP || 0,
          occluder: +p.occH / 128 || 0,
          treeTexture: tree ? texture(p.texFile, p.texFile + '.blp') : undefined,
          shadowKey: tree
            ? texture(p.shadow, 'ReplaceableTextures/Shadows/' + p.shadow + '.blp', true)
            : undefined,
        }
      }
      return { ...pos(o), key, scale: o.scale[0] }
    })
    const terrain = env.groundTilesets.map((id) =>
      texture(id, tiles[id].dir + '/' + tiles[id].file + '.blp'),
    )
    const corners = env.corners.flat()
    // The W3E cliff tag runs counter-clockwise from the southwest corner.
    const cliffTypes = table('TerrainArt/CliffTypes')
    const variationFor = require('mdx-m3-viewer/dist/cjs/viewer/handlers/w3x/variations').default
    const cliffs = [],
      tile = Uint8Array.from(corners, (c) => c.groundTexture)
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const i = y * stride + x,
          indices = [i, i + stride, i + stride + 1, i + 1]
        const levels = indices.map((j) => corners[j].layerHeight),
          base = Math.min(...levels)
        if (levels.every((h) => h === base) || indices.every((j) => corners[j].ramp)) continue
        const tag = levels.map((h) => String.fromCharCode(65 + h - base)).join('')
        const index = corners[i].cliffTexture
        const tableRow = cliffTypes[env.cliffTilesets[index === 15 ? 1 : index]]
        const dir = tableRow.cliffModelDir,
          key = dir + tag + variationFor(dir, tag, corners[i].cliffVariation)
        addModel(key, 'Doodads/Terrain/' + dir + '/' + key)
        const surface = texture(tableRow.texFile, tableRow.texDir + '/' + tableRow.texFile + '.blp')
        const ground = env.groundTilesets.indexOf(tableRow.groundTile)
        if (ground >= 0) for (const j of indices) tile[j] = ground
        cliffs.push({ x, y, key, surface, base: base - 2 })
      }
    for (const team of [0, 1, 2, 3, 12, 15]) {
      const n = String(team).padStart(2, '0')
      texture('team' + team, 'ReplaceableTextures/TeamColor/TeamColor' + n + '.blp')
    }
    for (const kind of ['Terrain', 'Unit'])
      addModel('DNC' + kind, 'Environment/DNC/DNCLordaeron/DNCLordaeron' + kind + '/DNCLordaeron' + kind)
    addModel('sloc', 'Objects/StartLocation/StartLocation')
    for (const name of [water.shoreSFile, water.shoreICFile, water.shoreOCFile])
      addModel(name, water.shoreDir + '/' + name + '/' + name + '0')
    const waterColors = ['Smin', 'Smax', 'Dmin', 'Dmax'].map((k) =>
      ['R', 'G', 'B', 'A'].map((c) => Number(water[k + '_' + c]) / 255),
    )
    const waterFrames = Array.from({ length: +water.numTex }, (_, i) =>
      texture('water' + i, water.texFile + String(i).padStart(2, '0') + '.blp'),
    )
    for (const name of [
      'HumanBuild',
      'Move',
      'Stop',
      'GatherGold',
      'Repair',
      'ReturnGoods',
      'RallyPoint',
      'Cancel',
      'Goldmine',
    ]) {
      icons[name] = texture(name, 'ReplaceableTextures/CommandButtons/BTN' + name + '.blp')
    }
    for (const k of ['Gold', 'Lumber', 'Human'])
      texture(k, 'UI/Feedback/Resources/Resource' + k + '.blp')
    for (const k of ['Small', 'Med', 'Large'])
      texture(k, 'ReplaceableTextures/Selection/SelectionCircle' + k + '.blp')
    texture('team', 'ReplaceableTextures/TeamColor/TeamColor01.blp')
    texture('glow', 'ReplaceableTextures/TeamGlow/TeamGlow01.blp')
    texture('shadow', 'Textures/Shadow.blp')
    texture('minibg', 'UI/Widgets/EscMenu/Human/human-options-menu-background.blp')
    texture('panel', 'UI/Widgets/ToolTips/Human/human-tooltip-background.blp')
    texture('cursor', 'UI/Cursor/HumanCursor.blp')
    for (let i = 1; i <= 4; i++) texture('frame' + i, 'UI/Console/Human/HumanUITile0' + i + '.blp')
    addModel('portrait', ui.hpea.file + '_Portrait')
    textures.minimap = m.get('war3mapMap.blp').arrayBuffer()
    return {
      fighters,
      spells,
      smoothWeights,
      guard,
      mapId: map.id,
      title: map.title,
      cols,
      rows,
      bounds,
      name: m.name,
      models,
      textures,
      icons,
      buildList,
      specs,
      objects,
      starts: units
        .filter((u) => u.id === 'sloc')
        .sort((a, b) => a.player - b.player)
        .map(pos),
      units: units
        .filter((u) => u.id !== 'sloc')
        .map((o) => ({
          ...pos(o),
          gold: o.goldAmount,
          // Older maps have 12 player slots, newer ones 24. Normalize neutral owners.
          player: o.player >= 24 ? o.player - 12 : o.player,
          scale: o.scale[0],
        })),
      fog,
      camera,
      zFog,
      cliffs,
      shadow,
      waterColors,
      waterRate: +water.texRate,
      ground: Float32Array.from(corners, (c) => c.groundHeight),
      wet: Uint8Array.from(corners, (c) => c.water),
      grid: pathing.pathing,
      terrain,
      waterFrames,
      waterLevel: corners[0].waterHeight + Number(water.height),
      waterHeights: Float32Array.from(corners, (c) => c.waterHeight + Number(water.height)),
      height: Float32Array.from(corners, (c) => c.groundHeight + c.layerHeight - 2),
      tile,
      variation: Uint8Array.from(corners, (c) => c.groundVariation),
    }
  } finally {
    for (const archive of archives) archive.close()
  }
}
module.exports = { loadWorld }
