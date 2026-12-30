import * as media from '../src/engine/media'
import * as audio from '../src/engine/audio'
import { Renderer } from '../src/engine/renderer'
import { exportMp4 } from '../src/engine/exporter'
import { EFFECTS } from '../src/core/effects'
import * as anim from '../src/core/anim'
import { GL } from '../src/engine/gl'
import { interpolate } from '../src/engine/flow'
import { PRESETS, TRANSITIONS, buildFx } from '../src/core/presets'
import { mkLayer, mkComp, mkEffect } from '../src/core/factory'
Object.assign(window, {
  PRESETS,
  TRANSITIONS,
  buildFx,
  mkLayer,
  mkComp,
  mkEffect,
  media,
  audio,
  Renderer,
  exportMp4,
  EFFECTS,
  anim,
  GL,
  interpolate,
  ready: true,
})
