import {readFileSync} from 'node:fs'
import {catalog,files} from './catalog.mjs'
const read = path => JSON.parse(readFileSync(new URL('../../'+path,import.meta.url)))
process.stdout.write(catalog(files.map(f=>read('assets/ships/'+f+'.json')),read('game/ships/properties.json')))
