const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

const runtimePath = path.resolve(__dirname, '../watchface/balance/index.js')
const importLines = [
  "import * as hmUI from '@zos/ui'",
  "import { Battery, Step, Time } from '@zos/sensor'",
  "import { log } from '@zos/utils'",
]

function read(value) {
  if (typeof value === 'function') return value()
  return value
}

function loadRuntime(initial = {}) {
  const current = {
    time: { date: 21, month: 11, day: 0 },
    steps: 0,
    battery: 75,
    ...initial,
  }
  const widgets = []
  const sensors = { time: [], step: [], battery: [] }
  const timers = new Map()
  const timerHistory = []
  const warnings = []
  let nextTimerId = 1
  let watchFace = null

  const hmUI = {
    widget: {
      IMG: 'IMG',
      IMG_TIME: 'IMG_TIME',
      IMG_LEVEL: 'IMG_LEVEL',
      TEXT_IMG: 'TEXT_IMG',
      WIDGET_DELEGATE: 'WIDGET_DELEGATE',
    },
    show_level: { ONLY_NORMAL: 1, ONAL_AOD: 2 },
    prop: { SRC: 'src', TEXT: 'text', VISIBLE: 'visible' },
    data_type: { WEATHER: 'WEATHER', WEATHER_CURRENT: 'WEATHER_CURRENT', BATTERY: 'BATTERY' },
    align: { LEFT: 'LEFT' },
    createWidget(kind, properties) {
      const widget = {
        kind,
        properties: { ...properties },
        updates: [],
        setProperty(property, value) {
          this.properties[property] = value
          this.updates.push({ property, value })
        },
      }
      if (kind === 'IMG' && widget.properties.visible === undefined) {
        widget.properties.visible = true
      }
      widgets.push(widget)
      return widget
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
  return { context, current, hmUI, sensors, timerHistory, timers, warnings, widgets, watchFace }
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
  runtime.current.battery = 26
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
  assert.equal(runtime.context.weatherIcon, null)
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
