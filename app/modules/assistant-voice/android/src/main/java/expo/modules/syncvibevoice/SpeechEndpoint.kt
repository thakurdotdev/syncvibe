package expo.modules.syncvibevoice

import android.content.Context
import com.konovalov.vad.silero.VadSilero
import com.konovalov.vad.silero.config.FrameSize
import com.konovalov.vad.silero.config.Mode
import com.konovalov.vad.silero.config.SampleRate
import java.io.Closeable

// One recurrent model per recording. The provider still owns the final transcript.
internal class SpeechEndpoint(context: Context, private val ended: () -> Unit) : Closeable {
  private val model = VadSilero(
    context, SampleRate.SAMPLE_RATE_16K, FrameSize.FRAME_SIZE_512, Mode.NORMAL,
    speechDurationMs = 96, silenceDurationMs = 800
  )
  private val frame = ByteArray(1024)
  private var filled = 0
  private var speaking = false
  private var finished = false

  fun accept(data: ByteArray, offset: Int, length: Int) {
    var cursor = offset
    val end = offset + length
    while (!finished && cursor < end) {
      val count = minOf(frame.size - filled, end - cursor)
      data.copyInto(frame, filled, cursor, cursor + count)
      cursor += count
      filled += count
      if (filled == frame.size) {
        filled = 0
        val speech = model.isSpeech(frame)
        if (speaking && !speech) {
          finished = true
          ended()
        }
        speaking = speech
      }
    }
  }

  override fun close() = model.close()
}
