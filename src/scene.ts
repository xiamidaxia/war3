import type {World} from './data'
import type {Spawn} from './combat'
export function readDraft(w:World):{units:Spawn[]}{throw Error('未找到场景')}
export function miniature(w:World){return document.createElement('canvas')}
