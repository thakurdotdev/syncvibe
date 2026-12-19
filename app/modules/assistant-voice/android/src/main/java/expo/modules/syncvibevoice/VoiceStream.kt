package expo.modules.syncvibevoice

// Keep reading the microphone while the provider is slow. Finish takes the
// remaining nonblocking reads, releases the mic, then sends the queued tail.
internal class VoiceStream {
  @Volatile private var cancelled = false
  @Volatile private var finishing = false
  @Volatile var drained = false
    private set
  @Volatile var written = 0
    private set

  fun finish() { finishing = true }
  fun cancel() { cancelled = true }

  fun pump(
    read: (ByteArray, Int, Int) -> Int,
    write: (ByteArray, Int, Int) -> Int,
    releaseMic: () -> Unit,
    started: () -> Unit,
    now: () -> Long,
    pause: () -> Unit
  ) {
    val queue = ByteArray(64000) // Two seconds at 16 kHz, mono PCM16.
    var head = 0
    var pending = 0
    var captured = false
    var sealed = false
    var stalledAt: Long? = null
    var finalReadAt: Long? = null
    while (!cancelled) {
      var count = 0
      if (!sealed) {
        val ending = finishing
        if (ending && finalReadAt == null) finalReadAt = now()
        if (pending < queue.size) {
          val tail = (head + pending) % queue.size
          count = read(queue, tail, minOf(640, queue.size - tail, queue.size - pending))
          check(count >= 0)
          pending += count
          if (!captured && count > 0 && !cancelled) {
            captured = true
            started()
          }
          if (ending && count == 0) {
            releaseMic()
            sealed = true
          }
        }
        // Don't keep capturing indefinitely or accept an overrun as a complete request.
        check(sealed || finalReadAt == null || now() - finalReadAt < 250L)
      }
      if (cancelled) return
      var sent = 0
      if (pending > 0) {
        sent = write(queue, head, minOf(pending, queue.size - head, 4096))
        check(sent >= 0)
        head = (head + sent) % queue.size
        pending -= sent
        written += sent
        if (sent > 0) stalledAt = null
        else {
          val since = stalledAt ?: now().also { stalledAt = it }
          check(now() - since < 1500L)
        }
      }
      if (sealed && pending == 0) {
        drained = true
        return
      }
      if (count == 0 && sent == 0) pause()
    }
  }
}
