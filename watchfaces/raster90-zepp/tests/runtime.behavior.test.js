const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

const runtimePath = path.resolve(__dirname, '../watchface/balance/index.js')
const motionPath = path.join(path.dirname(runtimePath), 'weather-motion.js')
const framesPath = path.join(path.dirname(runtimePath), 'weather-frames.js')
const importLines = [
  "import * as hmUI from '@zos/ui'",
  "import { Battery, Step, Time } from '@zos/sensor'",
  "import { log } from '@zos/utils'",
  "import { mountWeatherMotion } from './weather-motion'",
]

function loadBinding(filename, name, context = {}) {
  const source = fs.readFileSync(filename, 'utf8')
  const executable = source.replace(/^import .*\n/gm, '').replace(/^export /gm, '')
  return vm.runInNewContext(executable + '\n' + name, context, { filename })
}

function read(value) {
  if (typeof value === 'function') return value()
  return value
}

function loadRuntime(initial = {}) {
  const current = {
    time: { date: 21, month: 11, day: 0 },
    steps: 0,
    battery: 75,
    scene: 'WATCHFACE',
    screenStatus: 1,
    ...initial,
  }
  const widgets = []
  const sensors = { time: [], step: [], battery: [], screen: [] }
  const timers = new Map()
  const timeouts = new Map()
  const timerHistory = []
  const warnings = []
  let nextTimerId = 1
  let watchFace = null
  let now = 0

  const hmUI = {
    widget: {
      IMG: 'IMG',
      IMG_ANIM: 'IMG_ANIM',
      IMG_TIME: 'IMG_TIME',
      IMG_LEVEL: 'IMG_LEVEL',
      TEXT_IMG: 'TEXT_IMG',
      WIDGET_DELEGATE: 'WIDGET_DELEGATE',
    },
    show_level: { ONLY_NORMAL: 1, ONAL_AOD: 2 },
    prop: { SRC: 'src', TEXT: 'text', VISIBLE: 'visible', ANIM_STATUS: 'anim_status' },
    anim_status: { STOP: 'STOP' },
    data_type: { WEATHER: 'WEATHER', WEATHER_CURRENT: 'WEATHER_CURRENT', BATTERY: 'BATTERY' },
    align: { LEFT: 'LEFT' },
    createWidget(kind, properties) {
      if (current.rejectCreate?.(kind, properties, widgets)) throw new Error('widget creation failed')
      const widget = {
        kind,
        properties: { ...properties },
        updates: [],
        setProperty(property, value) {
          if (current.rejectUpdate?.(this, property, value)) return false
          this.properties[property] = value
          this.updates.push({ property, value })
        },
      }
      if (widget.properties.visible === undefined) {
        widget.properties.visible = true
      }
      widgets.push(widget)
      return widget
    },
    deleteWidget(widget) {
      if (current.rejectDelete) return false
      widget.deleted = true
    },
  }

  class Time {
    constructor() {
      sensors.time.push(this)
    }

    getDate() { return read(current.time.date) }
    getMonth() { return read(current.time.month) }
    getDay() { return read(current.time.day) }
  }

  class Step {
    constructor() {
      this.listeners = new Set()
      sensors.step.push(this)
    }

    getCurrent() { return read(current.steps) }
    onChange(callback) { this.listeners.add(callback) }
    offChange(callback) { this.listeners.delete(callback) }
    emit() { for (const callback of [...this.listeners]) callback() }
  }

  class Battery {
    constructor() {
      this.listeners = new Set()
      sensors.battery.push(this)
    }

    getCurrent() { return read(current.battery) }
    onChange(callback) { this.listeners.add(callback) }
    offChange(callback) { this.listeners.delete(callback) }
    emit() { for (const callback of [...this.listeners]) callback() }
  }

  class Screen {
    constructor() {
      this.listeners = new Set()
      sensors.screen.push(this)
    }

    getStatus() { return read(current.screenStatus) }
    onChange(callback) { this.listeners.add(callback) }
    offChange(callback) { this.listeners.delete(callback) }
    emit(status, liveStatus = status) {
      current.screenStatus = liveStatus
      for (const callback of [...this.listeners]) callback(status)
    }
  }

  function moveClock(time, punctual = true) {
    for (const [id, timer] of timeouts) {
      if (punctual && timer.due > time) break
      now = punctual ? timer.due : time
      timeouts.delete(id)
      timer.callback()
      if (!punctual) break
    }
    now = time
  }

  const source = fs.readFileSync(runtimePath, 'utf8')
  const executable = source
    .split(/\r?\n/)
    .filter((line) => !importLines.includes(line))
    .join('\n')

  const context = {
    hmUI,
    Battery,
    Step,
    Time,
    mountWeatherMotion: loadBinding(motionPath, 'mountWeatherMotion', {
      hmUI,
      app: { SCENE_WATCHFACE: 'WATCHFACE', getScene: () => read(current.scene) },
      sensor: current.noScreenSensor ? {} : { Screen },
      WEATHER_FRAME_BANKS: loadBinding(framesPath, 'WEATHER_FRAME_BANKS'),
      Date: { now: () => now },
      setTimeout(callback, delay) {
        if (current.rejectTimer) throw new Error('timeout unavailable')
        const id = nextTimerId++
        timeouts.set(id, { callback, due: now + delay })
        assert.equal(timeouts.size, 1, 'a generation owns at most one timeout')
        return id
      },
      clearTimeout(id) { timeouts.delete(id) },
    }),
    log: {
      getLogger() {
        return {
          info() {},
          debug() {},
          warn(message) { warnings.push(String(message)) },
        }
      },
    },
    WatchFace(configuration) { watchFace = configuration },
    setInterval(callback, interval) {
      const timer = { id: nextTimerId++, callback, interval, cleared: false }
      timers.set(timer.id, timer)
      timerHistory.push(timer)
      return timer.id
    },
    clearInterval(id) {
      const timer = timers.get(id)
      if (timer) timer.cleared = true
      timers.delete(id)
    },
  }

  vm.runInNewContext(executable, context, { filename: runtimePath })
  assert.ok(watchFace, 'runtime registers its WatchFace lifecycle')
  return {
    context, current, hmUI, sensors, timerHistory, timers, warnings, widgets, watchFace,
    moveClock, timeouts, jumpClock(time) { now = time },
  }
}

function glyphName(widget) {
  return path.basename(widget.properties.src, '.png')
}

function glyphList(widgets) {
  return Array.from(widgets, glyphName)
}

function stepsValue(runtime) {
  return runtime.context.stepUnavailableWidget.properties.visible
    ? '--'
    : runtime.context.stepText.properties.text
}

function unavailableDateGlyphs() {
  return ['space', 'space', 'space', 'space', 'minus', 'minus', 'space', 'space', 'space', 'space']
}

function batteryImage(runtime) {
  return runtime.context.batteryIcon.properties.src
}

function batteryTextWidget(runtime) {
  return runtime.widgets.find((widget) => widget.properties.type === runtime.hmUI.data_type.BATTERY)
}

test('build shows valid date and preserves legitimate zero steps and zero battery', () => {
  const runtime = loadRuntime({ battery: 0 })
  runtime.watchFace.build()

  assert.deepEqual(glyphList(runtime.context.dateWidgets), [
    's', 'u', 'n', 'space', '2', '1', 'space', 'n', 'o', 'v',
  ])
  assert.equal(runtime.context.stepText.kind, runtime.hmUI.widget.TEXT_IMG)
  assert.equal(stepsValue(runtime), '00000')
  assert.equal(batteryImage(runtime), 'images/utility/battery-red.png')
  assert.equal(runtime.context.stepText.properties.x, 15 + 207)
  assert.equal(runtime.context.stepText.properties.w, 90)
  assert.equal(runtime.context.stepUnavailableWidget.properties.x, 15 + 207 + 27)
  assert.equal(runtime.context.stepUnavailableWidget.properties.w, 36)
  assert.equal(runtime.context.stepUnavailableWidget.properties.visible, false)

  const nativeBatteryText = batteryTextWidget(runtime)
  assert.ok(nativeBatteryText, 'battery percentage stays sensor-bound')
  assert.equal(nativeBatteryText.properties.invalid_image, 'images/text/double-minus.png')
})

test('invalid values use explicit unavailable displays without aborting build', () => {
  const runtime = loadRuntime({
    time: { date: null, month: 11, day: 0 },
    steps: undefined,
    battery: null,
  })

  assert.doesNotThrow(() => runtime.watchFace.build())
  assert.deepEqual(glyphList(runtime.context.dateWidgets), unavailableDateGlyphs())
  assert.equal(stepsValue(runtime), '--')
  assert.equal(runtime.context.stepText.properties.text, '')
  assert.equal(batteryImage(runtime), 'images/utility/battery-white.png')
})

test('battery callbacks use the Wear OS tint thresholds on Balance', () => {
  const runtime = loadRuntime()
  runtime.watchFace.build()
  for (const [percent, band] of [
    [100, 'white'], [50, 'white'], [26, 'white'],
    [25, 'yellow'], [11, 'yellow'], [10, 'red'], [0, 'red'],
  ]) {
    runtime.current.battery = percent
    runtime.sensors.battery[0].emit()
    assert.equal(batteryImage(runtime), 'images/utility/battery-' + band + '.png', percent + '%')
  }
})

test('throwing reads stay isolated and recover on timer and sensor callbacks', () => {
  const throws = () => { throw new Error('sensor unavailable') }
  const runtime = loadRuntime({
    time: { date: throws, month: 11, day: 0 },
    steps: 0,
    battery: throws,
  })

  assert.doesNotThrow(() => runtime.watchFace.build())
  assert.deepEqual(glyphList(runtime.context.dateWidgets), unavailableDateGlyphs())
  assert.equal(stepsValue(runtime), '00000')
  assert.equal(batteryImage(runtime), 'images/utility/battery-white.png')
  assert.equal(runtime.warnings.filter((warning) => warning.includes('refresh failed')).length, 2)

  runtime.current.time = { date: 22, month: 11, day: 1 }
  runtime.timerHistory[0].callback()
  assert.deepEqual(glyphList(runtime.context.dateWidgets), [
    'm', 'o', 'n', 'space', '2', '2', 'space', 'n', 'o', 'v',
  ])

  runtime.current.steps = throws
  runtime.current.battery = 25
  const delegate = runtime.widgets.find((widget) => widget.kind === runtime.hmUI.widget.WIDGET_DELEGATE)
  assert.doesNotThrow(() => delegate.properties.resume_call())
  assert.equal(stepsValue(runtime), '--')
  assert.equal(batteryImage(runtime), 'images/utility/battery-yellow.png')

  runtime.current.steps = 42
  runtime.sensors.step[0].emit()
  assert.equal(stepsValue(runtime), '00042')

  runtime.current.battery = throws
  assert.doesNotThrow(() => runtime.sensors.battery[0].emit())
  assert.equal(batteryImage(runtime), 'images/utility/battery-white.png')
  runtime.current.battery = 10
  runtime.sensors.battery[0].emit()
  assert.equal(batteryImage(runtime), 'images/utility/battery-red.png')
})

test('destroy clears timers, listeners, and widget references before same-scope rebuild', () => {
  const runtime = loadRuntime()
  runtime.watchFace.build()

  const oldDateWidgets = [...runtime.context.dateWidgets]
  const oldStepText = runtime.context.stepText
  const oldStepUnavailableWidget = runtime.context.stepUnavailableWidget
  const oldTimer = runtime.timerHistory[0]
  const oldStepSensor = runtime.sensors.step[0]
  const oldBatterySensor = runtime.sensors.battery[0]
  const oldDateUpdateCounts = oldDateWidgets.map((widget) => widget.updates.length)
  const oldStepUpdateCounts = [oldStepText, oldStepUnavailableWidget].map((widget) => widget.updates.length)

  runtime.watchFace.onDestroy()
  assert.equal(oldTimer.cleared, true)
  assert.equal(runtime.timers.size, 0)
  assert.equal(oldStepSensor.listeners.size, 0)
  assert.equal(oldBatterySensor.listeners.size, 0)
  assert.equal(runtime.context.dateWidgets.length, 0)
  assert.equal(runtime.context.stepText, null)
  assert.equal(runtime.context.stepUnavailableWidget, null)
  assert.equal(runtime.context.timeWidget, null)
  assert.equal(runtime.context.weatherMotion, null)
  assert.equal(runtime.context.batteryIcon, null)
  assert.equal(runtime.context.timeSensor, null)
  assert.equal(runtime.context.stepSensor, null)
  assert.equal(runtime.context.batterySensor, null)
  assert.equal(runtime.context.stepChangeCallback, null)
  assert.equal(runtime.context.batteryChangeCallback, null)
  assert.equal(runtime.context.resumeDelegate, null)

  oldTimer.callback()
  assert.deepEqual(oldDateWidgets.map((widget) => widget.updates.length), oldDateUpdateCounts)
  oldStepSensor.emit()
  assert.deepEqual([oldStepText, oldStepUnavailableWidget].map((widget) => widget.updates.length), oldStepUpdateCounts)

  runtime.current.time.date = 22
  runtime.watchFace.build()
  const newDateWidgets = [...runtime.context.dateWidgets]
  assert.equal(runtime.timers.size, 1)
  assert.notEqual(newDateWidgets[0], oldDateWidgets[0])

  oldTimer.callback()
  assert.deepEqual(oldDateWidgets.map((widget) => widget.updates.length), oldDateUpdateCounts)
  assert.deepEqual([oldStepText, oldStepUnavailableWidget].map((widget) => widget.updates.length), oldStepUpdateCounts)
  assert.deepEqual(glyphList(newDateWidgets), [
    's', 'u', 'n', 'space', '2', '2', 'space', 'n', 'o', 'v',
  ])

  runtime.watchFace.onDestroy()
  assert.equal(runtime.timers.size, 0)
})

function loadMotion(initial) {
  const runtime = loadRuntime(initial)
  runtime.watchFace.build()
  const driver = runtime.widgets.find((widget) => widget.kind === 'IMG_ANIM')
  const delegate = runtime.widgets.find((widget) => widget.kind === 'WIDGET_DELEGATE')
  const screen = runtime.sensors.screen[0]
  const banks = runtime.widgets.filter((widget) => widget.properties.type === 'WEATHER')
  return {
    ...runtime, driver, delegate, screen, banks,
    wake: () => driver?.properties.anim_auto_resume_call(),
    phase: () => {
      const visible = banks.filter((widget) => widget.properties.visible && !widget.deleted)
      assert.equal(visible[0], banks[0], 'resting image stays behind the active frame')
      assert.ok(visible.length <= 2, 'show at most one overlay')
      return banks.indexOf(visible.at(-1))
    },
  }
}

test('weather uses the native condition for every phase at the same normal-only anchor', () => {
  const runtime = loadMotion()
  const { driver, banks, widgets } = runtime
  assert.deepEqual(
    ['anim_fps', 'anim_size', 'repeat_count', 'anim_repeat', 'display_on_restart', 'anim_status']
      .map((key) => driver.properties[key]),
    [4, 8, 1, false, true, 'STOP'],
  )
  assert.equal(banks.length, 8)
  for (const bank of banks) {
    assert.deepEqual(
      ['x', 'y', 'w', 'h', 'image_length', 'show_level'].map((key) => bank.properties[key]),
      [177, 60, 48, 48, 29, runtime.hmUI.show_level.ONLY_NORMAL],
    )
    assert.equal(bank.properties.image_array.length, 29)
    assert.equal(bank.properties.image_array[25], 'images/weather-bound/25.png')
  }
  const backing = widgets.find((widget) => widget.properties.src === 'images/weather-bound/25.png')
  assert.ok(widgets.indexOf(driver) < widgets.indexOf(backing))
  assert.ok(widgets.indexOf(backing) < widgets.indexOf(banks[0]))
  const temperature = widgets.find((widget) => widget.properties.type === 'WEATHER_CURRENT')
  assert.equal(temperature.properties.invalid_image, 'images/text/double-minus.png')
  const ambientWidgets = widgets.filter((widget) => widget.properties.show_level & runtime.hmUI.show_level.ONAL_AOD)
  assert.deepEqual(ambientWidgets.map((widget) => widget.kind), ['IMG_TIME', 'IMG'])
  assert.equal(ambientWidgets[1].properties.src, 'images/time/colon.png')
})

test('native wake plays eight phases once at four fps and restores frame zero', () => {
  const runtime = loadMotion()
  runtime.screen.emit(1)
  runtime.delegate.properties.resume_call()
  assert.equal(runtime.timeouts.size, 0)
  runtime.wake()
  runtime.moveClock(249)
  assert.equal(runtime.phase(), 0)
  for (let phase = 1; phase < 8; phase++) {
    runtime.moveClock(phase * 250)
    assert.equal(runtime.phase(), phase)
  }
  runtime.moveClock(1999)
  assert.equal(runtime.phase(), 7)
  runtime.moveClock(2000)
  assert.equal(runtime.phase(), 0)
  runtime.moveClock(5000)
  assert.equal(runtime.timeouts.size, 0)
  assert.equal(runtime.phase(), 0)
})

test('a delayed screen-off notification cannot cancel an already awake run', () => {
  const runtime = loadMotion()
  runtime.wake()
  runtime.moveClock(100)
  runtime.screen.emit(2, 1)
  runtime.current.screenStatus = undefined

  runtime.moveClock(250)
  assert.equal(runtime.phase(), 1)
  runtime.moveClock(1750)
  assert.equal(runtime.phase(), 7)
  runtime.moveClock(2000)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.driver.updates.length, 0)
})

test('a late navigation pause leaves a newly awake face at its scheduled first frame', () => {
  const runtime = loadMotion()
  runtime.wake()
  runtime.moveClock(100)
  runtime.delegate.properties.pause_call()
  runtime.moveClock(250)
  assert.equal(runtime.phase(), 1)
  runtime.moveClock(2000)
  assert.equal(runtime.phase(), 0)
})

test('navigation during the resting frame has to pass the normal scene check', () => {
  const runtime = loadMotion()
  runtime.wake()
  runtime.delegate.properties.pause_call()
  runtime.current.scene = 'APP'
  runtime.moveClock(250)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
  runtime.current.scene = 'WATCHFACE'
  runtime.delegate.properties.resume_call()
  assert.equal(runtime.timeouts.size, 0)
})

test('a native wake supersedes a long-delayed confirmation timer after suspension', () => {
  const runtime = loadMotion({ scene: 'AOD', screenStatus: 2 })
  runtime.wake()
  const [{ callback: delayedConfirmation }] = runtime.timeouts.values()
  runtime.jumpClock(5000)
  runtime.current.scene = 'WATCHFACE'
  runtime.current.screenStatus = 1
  runtime.wake()
  delayedConfirmation()
  runtime.moveClock(5250)
  assert.equal(runtime.phase(), 1)
})

test('wake confirmation starts once and waits for an event after its polls', () => {
  const runtime = loadMotion({ scene: 'AOD', screenStatus: 2 })
  runtime.wake()
  runtime.moveClock(100)
  runtime.delegate.properties.pause_call()
  runtime.current.scene = 'WATCHFACE'
  runtime.screen.emit(1)
  runtime.moveClock(349)
  assert.equal(runtime.phase(), 0)
  runtime.moveClock(350)
  assert.equal(runtime.phase(), 1)
  runtime.delegate.properties.pause_call()
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)

  runtime.current.scene = 'AOD'
  runtime.wake()
  runtime.moveClock(1851)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
  runtime.current.scene = 'WATCHFACE'
  runtime.delegate.properties.resume_call()
  runtime.moveClock(2101)
  assert.equal(runtime.phase(), 1)
  runtime.moveClock(3851)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
})

test('the first confirmation resumes after 6154 ms of timer suspension', () => {
  const runtime = loadMotion({ scene: 'AOD', screenStatus: 2 })
  runtime.wake()
  runtime.moveClock(6154, false)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 1)

  runtime.current.scene = 'WATCHFACE'
  runtime.current.screenStatus = 1
  runtime.moveClock(6653)
  assert.equal(runtime.phase(), 0)
  runtime.moveClock(6654)
  assert.equal(runtime.phase(), 1)
  runtime.moveClock(8404)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
})

test('screen off cancels a pending native wake after the polls stop', () => {
  const runtime = loadMotion({ scene: 'AOD', screenStatus: 2 })
  runtime.wake()
  runtime.moveClock(1500)
  assert.equal(runtime.timeouts.size, 0)
  runtime.screen.emit(2)
  runtime.current.scene = 'WATCHFACE'
  runtime.screen.emit(1)
  runtime.delegate.properties.resume_call()
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
})

test('a cold wake can wait for the face to become normal without a second notification', () => {
  const runtime = loadMotion({ scene: 'AOD', screenStatus: 2 })
  runtime.wake()
  runtime.moveClock(700)
  assert.equal(runtime.phase(), 0)
  runtime.current.scene = 'WATCHFACE'
  runtime.current.screenStatus = 1
  runtime.moveClock(999)
  assert.equal(runtime.phase(), 0)
  runtime.moveClock(1000)
  assert.equal(runtime.phase(), 1)
  runtime.moveClock(2750)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
})

test('a replaced confirmation callback cannot clear the scheduled frame timer', () => {
  const runtime = loadMotion({ scene: 'AOD', screenStatus: 2 })
  runtime.wake()
  const [{ callback: oldConfirmation }] = runtime.timeouts.values()
  runtime.current.scene = 'WATCHFACE'
  runtime.screen.emit(1)
  oldConfirmation()
  runtime.screen.emit(2)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
})

test('repeat wake replaces an active run and ignores the old timeout', () => {
  const runtime = loadMotion({ noScreenSensor: true })
  runtime.wake()
  runtime.moveClock(300)
  const [{ callback: oldTick }] = runtime.timeouts.values()
  assert.equal(runtime.phase(), 1)
  runtime.wake()
  oldTick()
  assert.equal(runtime.phase(), 0)
  runtime.moveClock(550)
  assert.equal(runtime.phase(), 1)
  runtime.moveClock(2300)
  assert.equal(runtime.phase(), 0)
})

test('screen off, AOD, late ticks, and teardown restore or fence the run', () => {
  const runtime = loadMotion()
  runtime.wake()
  runtime.moveClock(250)
  runtime.screen.emit(2)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)
  assert.deepEqual(runtime.driver.updates, [{ property: 'anim_status', value: 'STOP' }])

  runtime.screen.emit(1)
  runtime.wake()
  runtime.moveClock(500)
  runtime.current.scene = 'AOD'
  runtime.moveClock(750)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)

  runtime.current.scene = 'WATCHFACE'
  runtime.wake()
  runtime.moveClock(1000)
  runtime.moveClock(1500, false)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)

  runtime.wake()
  runtime.moveClock(1750)
  runtime.moveClock(1250, false)
  assert.equal(runtime.phase(), 0)
  assert.equal(runtime.timeouts.size, 0)

  runtime.wake()
  const [{ callback: oldTick }] = runtime.timeouts.values()
  const [oldScreenListener] = runtime.screen.listeners
  runtime.watchFace.onDestroy()
  runtime.watchFace.build()
  runtime.wake()
  oldScreenListener(1)
  oldTick()
  assert.equal(runtime.screen.listeners.size, 0)
  assert.equal(runtime.timeouts.size, 0)
})

test('an old navigation delegate cannot interrupt a rebuilt face', () => {
  const runtime = loadMotion()
  const earlierWidgetCount = runtime.widgets.length
  runtime.watchFace.onDestroy()
  runtime.watchFace.build()

  const newWidgets = runtime.widgets.slice(earlierWidgetCount)
  const driver = newWidgets.find((widget) => widget.kind === 'IMG_ANIM')
  const [, firstMovingFrame] = newWidgets.filter((widget) => widget.properties.type === 'WEATHER')
  const date = runtime.context.dateWidgets[0]
  const dateUpdates = date.updates.length
  driver.properties.anim_auto_resume_call()
  runtime.moveClock(250)
  assert.equal(firstMovingFrame.properties.visible, true)

  runtime.delegate.properties.pause_call()
  assert.equal(firstMovingFrame.properties.visible, true)
  assert.equal(runtime.timeouts.size, 1)
  runtime.delegate.properties.resume_call()
  assert.equal(date.updates.length, dateUpdates)
  runtime.moveClock(2000)
  assert.equal(firstMovingFrame.properties.visible, false)
  assert.equal(runtime.timeouts.size, 0)
})

test('optional motion failures leave a native bound static icon and temperature', () => {
  const scenarios = [
    { rejectCreate: (kind) => kind === 'IMG_ANIM' },
    {
      rejectCreate: (kind, properties, widgets) =>
        kind === 'IMG_LEVEL' && properties.type === 'WEATHER' &&
        widgets.filter((widget) => widget.properties.type === 'WEATHER').length === 3,
    },
    { rejectUpdate: (widget, property, value) => property === 'visible' && value === true },
    { rejectTimer: true },
  ]
  for (const initial of scenarios) {
    const runtime = loadMotion(initial)
    runtime.wake()
    runtime.moveClock(250)
    assert.equal(runtime.phase(), 0)
    assert.equal(runtime.timeouts.size, 0)
    assert.equal(runtime.warnings.length, 1)
    assert.ok(runtime.widgets.some((widget) => widget.properties.type === 'WEATHER_CURRENT'))
  }
})

test('static weather covers an overlay that cannot be hidden or deleted', () => {
  const runtime = loadMotion({ rejectDelete: true })
  runtime.wake()
  runtime.moveClock(250)
  assert.equal(runtime.phase(), 1)
  runtime.current.rejectUpdate = (widget, property, value) =>
    widget === runtime.banks[1] && property === 'visible' && value === false
  runtime.moveClock(500)

  assert.equal(runtime.banks[1].properties.visible, true)
  const [backing, replacement] = runtime.widgets.slice(-2)
  assert.equal(backing.properties.src, 'images/weather-bound/25.png')
  assert.deepEqual(replacement.properties.image_array, runtime.banks[0].properties.image_array)
  runtime.wake()
  assert.equal(runtime.timeouts.size, 0)
  assert.equal(runtime.screen.listeners.size, 0)
  assert.equal(runtime.warnings.length, 1)
})
