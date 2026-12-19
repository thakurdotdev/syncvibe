package expo.modules.syncvibevoice

import java.io.ByteArrayOutputStream

// Standalone JVM regression tests. Compile with VoiceStream.kt and InputSupport.kt.
fun main() {
  val samples = ByteArray(96000) { it.toByte() }
  val sent = ByteArrayOutputStream()
  var cursor = 0
  var released = false
  var clock = 0L
  var starts = 0
  val stream = VoiceStream()
  stream.pump(
    read = { data, offset, size ->
      check(!released)
      val count = minOf(size, samples.size - cursor)
      samples.copyInto(data, offset, cursor, cursor + count)
      cursor += count
      if (cursor >= 92000) stream.finish()
      count
    },
    write = { data, offset, size ->
      if (cursor >= 90000 && clock < 200) 0
      else minOf(size, 500).also { sent.write(data, offset, it) }
    },
    releaseMic = { check(clock < 200); released = true },
    started = { starts++ }, now = { clock }, pause = { clock += 10 }
  )
  check(starts == 1 && released && stream.drained && samples.contentEquals(sent.toByteArray()))

  for (scenario in listOf("cancel", "full", "blocked")) {
    val cancel = scenario == "cancel"
    var first = true
    val blocked = VoiceStream()
    var time = 0L
    val result = runCatching {
      blocked.pump(
        read = { _, _, size -> if (first || scenario == "full") size.also { first = false } else 0 },
        write = { _, _, _ -> 0 }, releaseMic = {}, started = {},
        now = { time }, pause = { time += 10; if (cancel) blocked.cancel() else blocked.finish() }
      )
    }
    check(!blocked.drained && result.isSuccess == cancel)
    check(time == when (scenario) {
      "cancel" -> 10L
      "full" -> 260L
      else -> 1500L
    })
  }

  val support = InputSupport()
  check(support.canAttempt("a", 0))
  support.failed(0, true)
  check(!support.canAttempt("a", 20000))
  check(support.canAttempt("b", 20000))
  support.verified(20000)
  support.failed(21000, true)
  check(!support.canAttempt("b", 22000))
  check(support.canAttempt("b", 36000))
  support.failed(4000000, true)
  check(!support.canAttempt("b", 4020000))
  check(support.canAttempt("b", 4600000))
  support.failed(4600000)
  check(support.canAttempt("b", 4615000))
}
