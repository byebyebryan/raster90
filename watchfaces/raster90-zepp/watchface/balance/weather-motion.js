import * as hmUI from '@zos/ui'
import * as app from '@zos/app'
import * as sensor from '@zos/sensor'
import { WEATHER_FRAME_BANKS } from './weather-frames'

var TILE_SIZE = 48
var FRAME_RATE = 4
var FRAME_MS = 1000 / FRAME_RATE
var DURATION_MS = WEATHER_FRAME_BANKS.length * FRAME_MS
var WAKE_CONFIRM_POLLS = 6
var ONLY_NORMAL = hmUI.show_level.ONLY_NORMAL
var UNKNOWN_WEATHER_INDEX = 25
var SCREEN_ON = 1
var SCREEN_OFF = 2

export function mountWeatherMotion(x, y, warn) {
  var overlays = []
  var driver = null
  var screen = null
  var screenStatus = null
  var screenListener = null
  var run = null
  var timer = null
  var visible = 0
  var armed = false

  function weatherBank(paths) {
    var bank = hmUI.createWidget(hmUI.widget.IMG_LEVEL, {
      x: x, y: y, w: TILE_SIZE, h: TILE_SIZE,
      image_array: paths,
      image_length: paths.length,
      type: hmUI.data_type.WEATHER,
      show_level: ONLY_NORMAL,
    })
    if (!bank) throw new Error('missing weather image widget')
    return bank
  }

  function mountRest() {
    // This also masks the native clock if Zepp has no condition to draw.
    hmUI.createWidget(hmUI.widget.IMG, {
      x: x, y: y, w: TILE_SIZE, h: TILE_SIZE,
      src: WEATHER_FRAME_BANKS[0][UNKNOWN_WEATHER_INDEX],
      show_level: ONLY_NORMAL,
    })
    weatherBank(WEATHER_FRAME_BANKS[0])
  }

  function setVisible(widget, state) {
    if (widget.setProperty(hmUI.prop.VISIBLE, state) === false) {
      throw new Error('weather widget refused visibility update')
    }
  }

  function showFrame(next) {
    if (next === visible) return
    // A native bank can draw nothing while data is missing. Keep the
    // resting stack underneath and remove the old overlay on every step.
    if (next) setVisible(overlays[next - 1], true)
    if (visible) setVisible(overlays[visible - 1], false)
    visible = next
  }

  function clearTimer() {
    if (timer !== null) clearTimeout(timer)
    timer = null
  }

  function forgetRun() {
    // A callback may already be queued. Remove its authority first.
    run = null
    clearTimer()
  }

  function unsubscribe() {
    if (screenListener && typeof screen.offChange === 'function') {
      try {
        screen.offChange(screenListener)
      } catch (error) {
        warn('weather screen listener cleanup failed: ' + error)
      }
    }
    screenListener = null
  }

  function remove(widget) {
    if (!widget) return true
    try {
      if (typeof hmUI.deleteWidget === 'function' && hmUI.deleteWidget(widget) !== false) {
        return true
      }
    } catch (error) {
      // Conceal the widget if the runtime cannot delete it.
    }
    try {
      setVisible(widget, false)
      return true
    } catch (error) {
      return false
    }
  }

  function fail(error) {
    armed = false
    forgetRun()
    unsubscribe()
    var cleared = remove(driver)
    driver = null
    overlays.forEach(function (widget) {
      if (!remove(widget)) cleared = false
    })
    overlays = []
    visible = 0
    if (!cleared) mountRest()
    warn('weather motion unavailable: ' + error)
  }

  function settle() {
    forgetRun()
    if (!armed) return
    try {
      showFrame(0)
    } catch (error) {
      fail(error)
    }
  }

  function currentScreenStatus() {
    if (screen && typeof screen.getStatus === 'function') {
      try {
        var status = screen.getStatus()
        if (status === SCREEN_ON || status === SCREEN_OFF) return status
      } catch (error) {
        // Scene is the required normal-mode check. Screen status is optional.
      }
    }
    return screenStatus
  }

  function isNormal() {
    try {
      return app.SCENE_WATCHFACE !== undefined &&
        app.getScene() === app.SCENE_WATCHFACE && currentScreenStatus() !== SCREEN_OFF
    } catch (error) {
      return false
    }
  }

  function schedule(active, callback, delay) {
    clearTimer()
    try {
      var scheduled = setTimeout(function () {
        if (run !== active || timer !== scheduled) return
        timer = null
        callback(active)
      }, Math.max(1, delay))
      timer = scheduled
    } catch (error) {
      fail(error)
    }
  }

  function advance(active) {
    var elapsed = Date.now() - active.started
    var next = (visible + 1) * FRAME_MS
    if (!isNormal() || elapsed < active.elapsed ||
        elapsed >= DURATION_MS || elapsed >= next + FRAME_MS) {
      settle()
      return
    }

    active.elapsed = elapsed
    if (elapsed < next) {
      schedule(active, advance, next - elapsed)
      return
    }
    try {
      showFrame(visible + 1)
    } catch (error) {
      fail(error)
      return
    }
    schedule(active, advance, (visible + 1) * FRAME_MS - elapsed)
  }

  function confirmWake(active) {
    if (!active || active.started !== null) return
    if (isNormal()) {
      active.started = Date.now()
      schedule(active, advance, FRAME_MS)
    } else if (timer === null && active.pollsLeft > 0) {
      // Zepp can suspend timers while asleep. After a bounded number of polls,
      // let a screen or resume event confirm this native wake.
      active.pollsLeft -= 1
      schedule(active, confirmWake, FRAME_MS)
    }
  }

  function onNativeWake() {
    if (!armed) return
    var now = Date.now()
    if (run && run.started === null) {
      var waiting = now - run.requested
      if (waiting >= 0 && waiting < FRAME_MS) return
    }
    settle()
    if (!armed) return
    run = { requested: now, started: null, elapsed: 0, pollsLeft: WAKE_CONFIRM_POLLS }
    confirmWake(run)
  }

  function pause() {
    var playing = run !== null
    settle()
    if (!playing || !driver) return
    try {
      driver.setProperty(hmUI.prop.ANIM_STATUS, hmUI.anim_status.STOP)
    } catch (error) {
      fail(error)
    }
  }

  function attachScreen() {
    if (typeof sensor.Screen !== 'function') return
    try {
      screen = new sensor.Screen()
      if (typeof screen.onChange !== 'function') return
      screenListener = function (status) {
        if (!armed) return
        if (status === SCREEN_ON || status === SCREEN_OFF) screenStatus = status
        // A queued off event can arrive once the screen is already awake.
        var latest = currentScreenStatus()
        if (latest === SCREEN_OFF && status === SCREEN_ON) return
        screenStatus = latest
        if (screenStatus === SCREEN_OFF) pause()
        else if (screenStatus === SCREEN_ON) confirmWake(run)
      }
      screen.onChange(screenListener)
    } catch (error) {
      unsubscribe()
      warn('weather screen status unavailable: ' + error)
    }
  }

  // Keep the restart widget normally visible behind the opaque backing.
  // Its completion event does not identify the playback that completed.
  try {
    driver = hmUI.createWidget(hmUI.widget.IMG_ANIM, {
      x: x, y: y,
      anim_path: 'anim',
      anim_prefix: 'clear_day',
      anim_ext: 'png',
      anim_fps: FRAME_RATE,
      anim_size: WEATHER_FRAME_BANKS.length,
      anim_status: hmUI.anim_status.STOP,
      repeat_count: 1,
      anim_repeat: false,
      display_on_restart: true,
      anim_auto_resume_call: onNativeWake,
      show_level: ONLY_NORMAL,
    })
  } catch (error) {
    warn('weather wake widget unavailable: ' + error)
  }
  mountRest()

  if (driver) {
    try {
      WEATHER_FRAME_BANKS.slice(1).forEach(function (paths) {
        var overlay = weatherBank(paths)
        overlays.push(overlay)
        setVisible(overlay, false)
      })
      armed = true
      attachScreen()
    } catch (error) {
      fail(error)
    }
  }

  return {
    resume: function () {
      confirmWake(run)
    },
    pause: function () {
      // A late navigation callback can arrive during startup. The resting
      // tile stays visible until the timer confirms the watch face is active.
      if (run && visible === 0 && (run.started === null || isNormal())) return
      pause()
    },
    dispose: function () {
      armed = false
      forgetRun()
      unsubscribe()
    },
  }
}
