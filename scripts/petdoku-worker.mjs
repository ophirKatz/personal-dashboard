// One worker of generate-game-levels.mjs: builds the Petdoku levels it is asked for.
import { parentPort } from 'node:worker_threads'
import { generatePetdokuLevel } from '../src/features/games/puzzles/petdoku.ts'

parentPort.on('message', level => parentPort.postMessage({ level, data: generatePetdokuLevel(level) }))
