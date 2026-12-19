package expo.modules.syncvibevoice

// RecognitionSupport describes languages. Only actual pipe reads confirm PCM support.
internal class InputSupport {
  private var provider: String? = null
  private var verifiedUntil = 0L
  private var retryAt = 0L

  fun canAttempt(service: String?, now: Long): Boolean {
    if (provider != service) {
      provider = service
      verifiedUntil = 0
      retryAt = 0
    }
    return now >= retryAt
  }

  fun verified(now: Long) {
    verifiedUntil = now + 60 * 60 * 1000L
    retryAt = 0
  }

  fun failed(now: Long, ignoredStream: Boolean = false) {
    // A known working service can be temporarily busy or lose the microphone.
    retryAt = now + if (ignoredStream && now >= verifiedUntil) 10 * 60 * 1000L else 15_000L
  }
}
