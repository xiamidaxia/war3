const fs = require('node:fs')
const path = require('node:path')

const root = process.env.WAR3_DIR || '/Applications/Warcraft III (Legacy)'

// Only known local melee maps can be opened through IPC. Never take a path from the renderer.
const pool = [
  ['lt', '失落的神庙', '(4)LostTemple.w3m'],
  ['lt-tft', '失落的神庙 · 雪地', 'FrozenThrone/(4)LostTemple.w3x'],
  ['tr', '海龟岛', 'FrozenThrone/(4)TurtleRock.w3x'],
  ['tm', '扭曲草地', 'FrozenThrone/(4)TwistedMeadows.w3x'],
  ['ei', '回音岛', 'FrozenThrone/(2)EchoIsles.w3x'],
  ['ts', '特瑞纳斯之站', 'FrozenThrone/(2)TerenasStand.w3x'],
  ['ts-lv', '特瑞纳斯之站 LV', 'FrozenThrone/(2)TerenasStand_LV.w3x'],
  ['az', '亚马逊', 'FrozenThrone/Community/(2)Amazonia.w3x'],
  ['lr', '最后的避难所', 'FrozenThrone/Community/(2)LastRefuge-1.3.w3x'],
  ['sv', '神秘山谷', 'FrozenThrone/(2)SecretValley.w3x'],
  ['mv', '融雪山谷', 'FrozenThrone/(2)MeltingValley.w3x'],
  ['ttr', '两河流域', 'FrozenThrone/(2)TheTwoRivers.w3x'],
  ['gw', '豺狼人森林', 'FrozenThrone/(6)GnollWood.w3x'],
].map(([id, title, file]) => {
  const [, players, name] = path.basename(file).match(/^\((\d+)\)(.+)\.w3[mx]$/)
  return { id, title, name, players: Number(players), file: path.join(root, 'Maps', file) }
})

function findMap(key) {
  if (typeof key !== 'string') return
  const name = key.toLowerCase().replaceAll(' ', '')
  const id = name === 'losttemp' ? 'lt' : name
  return pool.find((map) => map.id === id || map.name.toLowerCase() === id)
}

function installedMaps() {
  return pool.filter((map) => fs.existsSync(map.file)).map(({ file, ...map }) => map)
}

module.exports = { root, findMap, installedMaps }
