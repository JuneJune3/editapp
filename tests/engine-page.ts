import * as media from '../src/engine/media'
import * as audio from '../src/engine/audio'
import { Renderer } from '../src/engine/renderer'
import { exportMp4 } from '../src/engine/exporter'
import { EFFECTS } from '../src/core/effects'
import * as anim from '../src/core/anim'
import { GL } from '../src/engine/gl'
import { interpolate } from '../src/engine/flow'
Object.assign(window, { media, audio, Renderer, exportMp4, EFFECTS, anim, GL, interpolate, ready: true })
