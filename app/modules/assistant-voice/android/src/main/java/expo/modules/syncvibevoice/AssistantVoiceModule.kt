package expo.modules.syncvibevoice

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.Locale

class AssistantVoiceModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var pending: Promise? = null
  private var recognizer: SpeechRecognizer? = null
  private var speaker: TextToSpeech? = null
  private val timeout = Runnable { finish(null, "Speech timed out") }

  override fun definition() = ModuleDefinition {
    Name("SyncVibeVoice")
    Events("partial", "level")

    AsyncFunction("listen") { locale: String, promise: Promise ->
      begin(promise) {
        val language = if (locale == "auto") {
          if (Locale.getDefault().language == "hi") "hi-IN" else "en-IN"
        } else locale
        listen(language, promise, Build.VERSION.SDK_INT >= 34)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("listenCandidates") { promise: Promise ->
      begin(promise) {
        val language = if (Locale.getDefault().language == "hi") "hi-IN" else "en-IN"
        listen(language, promise, Build.VERSION.SDK_INT >= 34, true)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("speak") { text: String, locale: String, promise: Promise ->
      begin(promise) { speak(text, locale, promise) }
    }.runOnQueue(Queues.MAIN)

    // Keep the promise alive until onResults. Partial text must never execute a command.
    AsyncFunction("stopListening") {
      recognizer?.stopListening()
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancel") { finish(null) }.runOnQueue(Queues.MAIN)
    OnActivityEntersBackground { main.post { finish(null) } }
    OnDestroy { main.post { finish(null) } }
  }

  private fun begin(promise: Promise, action: () -> Unit) {
    finish(null)
    pending = promise
    main.postDelayed(timeout, 20000)
    try {
      action()
    } catch (_: Exception) {
      finish(null, "Speech unavailable")
    }
  }

  private fun finish(result: Any?, error: String? = null) {
    val promise = pending ?: return
    pending = null
    main.removeCallbacks(timeout)
    recognizer?.destroy()
    recognizer = null
    speaker?.shutdown()
    speaker = null
    if (error != null) promise.reject("ERR_VOICE", error, null) else promise.resolve(result)
  }

  private fun listen(locale: String, promise: Promise, switching: Boolean, candidates: Boolean = false) {
    val context = requireNotNull(appContext.reactContext)
    check(SpeechRecognizer.isRecognitionAvailable(context))
    val engine = SpeechRecognizer.createSpeechRecognizer(context)
    recognizer = engine
    engine.setRecognitionListener(object : RecognitionListener {
      private var last = ""
      private var started = false
      private fun best(data: Bundle?) =
        data?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()

      override fun onPartialResults(data: Bundle?) {
        if (pending !== promise || recognizer !== engine) return
        val text = best(data) ?: return
        if (text.isNotEmpty() && text != last) {
          last = text
          sendEvent("partial", mapOf("text" to text))
        }
      }

      override fun onResults(data: Bundle?) {
        if (pending !== promise || recognizer !== engine) return
        val text = best(data)
        if (text.isNullOrBlank()) return finish(null, "No speech")
        if (!candidates) return finish(text)
        val scores = data?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
        val results = data?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty()
        finish(results.take(5).mapIndexed { index, value ->
          val score = scores?.getOrNull(index)?.takeIf { it in 0f..1f }
          mapOf("text" to value.trim(), "confidence" to score?.toDouble())
        })
      }

      override fun onError(error: Int) {
        if (pending !== promise || recognizer !== engine) return
        // Retry setup once if a language pack is missing. Never replay a spoken command.
        if (switching && !started && last.isEmpty() &&
          (error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ||
            error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED)) {
          recognizer = null
          engine.destroy()
          main.post {
            if (pending !== promise) return@post
            try {
              listen(locale, promise, false, candidates)
            } catch (_: Exception) {
              finish(null, "Speech unavailable")
            }
          }
        } else finish(null, "Recognition failed")
      }

      override fun onReadyForSpeech(params: Bundle?) {}
      override fun onBeginningOfSpeech() { started = true }
      // The recognizer already owns the mic. Send only a throttled loudness value.
      private var lastMeterAt = 0L
      override fun onRmsChanged(rmsdB: Float) {
        if (pending !== promise || recognizer !== engine || !rmsdB.isFinite()) return
        val now = android.os.SystemClock.elapsedRealtime()
        if (now - lastMeterAt < 80L) return
        lastMeterAt = now
        sendEvent("level", mapOf("value" to ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)))
      }
      override fun onBufferReceived(buffer: ByteArray?) {}
      override fun onEndOfSpeech() {}
      override fun onEvent(eventType: Int, params: Bundle?) {}
    })
    engine.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, locale)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      if (candidates) putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
      if (switching && Build.VERSION.SDK_INT >= 34) {
        val languages = arrayListOf("en-IN", "hi-IN")
        putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_SWITCH, RecognizerIntent.LANGUAGE_SWITCH_BALANCED)
        putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES, languages)
        putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES, languages)
      }
    })
  }

  // Only reopen the microphone after local readback has actually finished.
  private fun speak(text: String, locale: String, promise: Promise) {
    speaker = TextToSpeech(requireNotNull(appContext.reactContext)) { status ->
      main.post {
        if (pending !== promise) return@post
        val engine = speaker ?: return@post
        if (status != TextToSpeech.SUCCESS ||
          engine.setLanguage(Locale.forLanguageTag(locale)) < 0 ||
          engine.voice?.isNetworkConnectionRequired != false) {
          finish(null, "Local voice unavailable")
          return@post
        }
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(id: String?) {}
          override fun onDone(id: String?) {
            main.post { if (pending === promise) finish("done") }
          }
          override fun onError(id: String?) {
            main.post { if (pending === promise) finish(null, "Readback failed") }
          }
        })
        if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, "confirmation") == TextToSpeech.ERROR) {
          finish(null, "Readback failed")
        }
      }
    }
  }
}
