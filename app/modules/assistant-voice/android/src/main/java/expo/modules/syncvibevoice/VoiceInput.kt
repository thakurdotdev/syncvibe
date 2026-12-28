package expo.modules.syncvibevoice

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.speech.RecognizerIntent
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.Closeable
import kotlin.concurrent.thread

// API 33+. Only the recognition service receives PCM. No files or audio cross the JS bridge.
internal class VoiceInput : Closeable {
  private val pipe = ParcelFileDescriptor.createPipe()
  private val reader = ParcelFileDescriptor.AutoCloseInputStream(pipe[0])
  private val writer = pipe[1]
  private val stream = VoiceStream()
  @Volatile private var stopped = false

  fun attach(intent: Intent) {
    intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, pipe[0])
    intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, RATE)
    intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
    intent.putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, ENCODING)
  }

  // Some providers accept the intent but ignore its descriptor and open another mic.
  fun consumed(): Boolean = runCatching { stream.written > reader.available() }.getOrDefault(false)

  @SuppressLint("MissingPermission")
  fun start(context: Context, onEndpoint: () -> Unit, onStarted: (Long) -> Unit, onFailure: () -> Unit) {
    thread(name = "SyncVibeVoice") {
      var recorder: AudioRecord? = null
      var detector: SpeechEndpoint? = null
      try {
        if (stopped) return@thread
        val fd = writer.fileDescriptor
        val flags = Os.fcntlInt(fd, OsConstants.F_GETFL, 0)
        Os.fcntlInt(fd, OsConstants.F_SETFL, flags or OsConstants.O_NONBLOCK)
        val minimum = AudioRecord.getMinBufferSize(RATE, CHANNEL, ENCODING)
        check(minimum > 0)
        // Two seconds of capture headroom while the service binds and starts reading.
        recorder = AudioRecord(
          MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE, CHANNEL,
          ENCODING, maxOf(minimum, RATE * 4)
        )
        check(recorder.state == AudioRecord.STATE_INITIALIZED)
        if (stopped) return@thread
        recorder.startRecording()
        check(recorder.recordingState == AudioRecord.RECORDSTATE_RECORDING)
        val mic = recorder
        stream.pump(
          read = { data, offset, size ->
            val count = mic.read(data, offset, size, AudioRecord.READ_NON_BLOCKING)
            if (count > 0 && detector != null) {
              runCatching { detector?.accept(data, offset, count) }.onFailure {
                runCatching { detector?.close() }
                detector = null
              }
            }
            count
          },
          write = { data, offset, size ->
            try {
              Os.write(fd, data, offset, size)
            } catch (error: ErrnoException) {
              if (error.errno != OsConstants.EAGAIN) throw error
              0
            }
          },
          releaseMic = { mic.release(); recorder = null },
          started = {
            onStarted(System.currentTimeMillis())
            // Let the recognizer bind while the detector loads.
            detector = runCatching { SpeechEndpoint(context, onEndpoint) }.getOrNull()
          },
          now = SystemClock::elapsedRealtime,
          pause = { Thread.sleep(10) }
        )
      } catch (_: Exception) {
        if (!stopped) onFailure()
      } finally {
        runCatching { recorder?.release() }
        runCatching { writer.close() }
        runCatching { detector?.close() }
      }
    }
  }

  fun finish() = stream.finish()

  fun delivered() = stream.drained && consumed() &&
    runCatching { reader.available() == 0 }.getOrDefault(false)

  override fun close() {
    stopped = true
    stream.cancel()
    runCatching { reader.close() }
  }

  companion object {
    private const val RATE = 16000
    private const val ENCODING = AudioFormat.ENCODING_PCM_16BIT
    private const val CHANNEL = AudioFormat.CHANNEL_IN_MONO
  }
}
