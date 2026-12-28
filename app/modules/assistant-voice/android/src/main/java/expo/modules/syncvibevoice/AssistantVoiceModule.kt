package expo.modules.syncvibevoice

import android.Manifest
import android.content.pm.PackageManager
import android.content.Context
import android.provider.Settings
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.view.HapticFeedbackConstants
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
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
  private var recordingId: Int? = null
  private var recognizer: SpeechRecognizer? = null
  private var localEngine = false
  private var listening = false
  private val inputSupport = InputSupport()
  private var speaker: TextToSpeech? = null
  private var speakerReady = false
  private var utterance = 0L
  private var switchRetryAt = 0L
  private var preferredEnglish: String? = null
  private var localeRetryAt = 0L
  private var audioFocusRequest: AudioFocusRequest? = null
  private var activeSession: ListenSession? = null

  private class ListenSession(
    val promise: Promise,
    val locale: String,
    val switching: Boolean,
    val candidates: Boolean,
    val localeRetried: Boolean,
    var input: VoiceInput? = null,
    var ready: Boolean = false,
    var finishing: Boolean = false,
    var manualFinish: Boolean = false,
    var last: String = "",
    var started: Boolean = false,
    var lastMeterAt: Long = 0L,
  )

  private val timeout = Runnable {
    val session = activeSession
    if (session != null && session.input?.consumed() == false) inputFailed(session, true)
    else finish(null, "ERR_VOICE_TIMEOUT", "Speech timed out")
  }

  private fun canSwitchLanguages() =
    Build.VERSION.SDK_INT >= 34 && SystemClock.elapsedRealtime() >= switchRetryAt

  private fun defaultLocale(): String =
    if (Locale.getDefault().language == "hi") "hi-IN" else "en-IN"

  private fun fallbackLocale(failed: String): String? {
    val device = Locale.getDefault()
    if (device.language != "en" || !failed.startsWith("en-")) return null
    val tag = device.toLanguageTag()
    return if (tag.isNotBlank() && !tag.equals(failed, ignoreCase = true)) tag else null
  }

  override fun definition() = ModuleDefinition {
    Name("SyncVibeVoice")
    Events("partial", "level", "ready", "endOfSpeech")

    Function("canRecord") {
      appContext.reactContext?.checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
        PackageManager.PERMISSION_GRANTED
    }

    AsyncFunction("prepare") { ->
      val context = appContext.reactContext ?: return@AsyncFunction Unit
      if (!listening) {
        val cold = recognizer == null
        val engine = ensureRecognizer(context)
        if (Build.VERSION.SDK_INT >= 33 && cold) {
          warmRecognizer(context, engine)
        }
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("release") { ->
      finish(null)
      destroyRecognizer()
      destroySpeaker()
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("listen") { locale: String, promise: Promise ->
      begin(promise, READY_TIMEOUT_MS) {
        val language = if (locale == "auto") defaultLocale() else locale
        listen(language, promise, canSwitchLanguages())
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("listenCandidates") { promise: Promise ->
      begin(promise, READY_TIMEOUT_MS) {
        listen(defaultLocale(), promise, canSwitchLanguages(), true)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("listenSession") { id: Int, locale: String, promise: Promise ->
      begin(promise, READY_TIMEOUT_MS) {
        recordingId = id
        val candidates = locale == "auto"
        listen(if (candidates) defaultLocale() else locale, promise, canSwitchLanguages(), candidates)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancelSession") { id: Int ->
      if (recordingId == id) finish(null)
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("speak") { text: String, locale: String, promise: Promise ->
      begin(promise, TTS_TIMEOUT_MS) { speak(text, locale, promise) }
    }.runOnQueue(Queues.MAIN)

    // Keep the promise alive until onResults. Partial text must never execute a command.
    AsyncFunction("stopListening") { ->
      if (listening && activeSession?.finishing == false) {
        activeSession?.finishing = true
        activeSession?.manualFinish = true
        scheduleTimeout(FINALIZE_TIMEOUT_MS)
        val input = activeSession?.input
        if (input != null) input.finish() else recognizer?.stopListening()
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancel") { -> finish(null) }.runOnQueue(Queues.MAIN)
    OnActivityEntersBackground {
      main.post {
        finish(null)
        destroyRecognizer()
        destroySpeaker()
      }
    }
    OnDestroy {
      main.post {
        finish(null)
        destroyRecognizer()
        destroySpeaker()
      }
    }
  }

  private fun scheduleTimeout(delayMs: Long) {
    main.removeCallbacks(timeout)
    main.postDelayed(timeout, delayMs)
  }

  private fun requestAudioFocus() {
    val context = appContext.reactContext ?: return
    val manager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANT)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        .setOnAudioFocusChangeListener { _ -> }
        .build()
      audioFocusRequest = request
      manager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      manager.requestAudioFocus(null, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
    }
  }

  private fun abandonAudioFocus() {
    val context = appContext.reactContext ?: return
    val manager = context.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioFocusRequest?.let { manager.abandonAudioFocusRequest(it) }
      audioFocusRequest = null
    } else {
      @Suppress("DEPRECATION")
      manager.abandonAudioFocus(null)
    }
  }

  private fun begin(promise: Promise, initialTimeoutMs: Long, action: () -> Unit) {
    finish(null)
    pending = promise
    scheduleTimeout(initialTimeoutMs)
    try {
      requestAudioFocus()
      action()
    } catch (_: Exception) {
      destroyRecognizer()
      finish(null, "ERR_VOICE_UNAVAILABLE", "Speech unavailable")
    }
  }

  private fun finish(result: Any?, code: String = "ERR_VOICE", error: String? = null) {
    val promise = pending ?: return
    pending = null
    recordingId = null
    // Some services consume external PCM but never finalize it. Let the
    // provider own the mic on the next attempt, without splicing recordings.
    activeSession?.let { session ->
      if (session.input != null && session.last.isNotBlank() &&
        (code == "ERR_VOICE_NO_SPEECH" || code == "ERR_VOICE_TIMEOUT")) {
        inputSupport.failed(SystemClock.elapsedRealtime())
      }
    }
    activeSession?.input?.close()
    activeSession = null
    main.removeCallbacks(timeout)
    // Canceled engines may still have queued callbacks. Only reuse after a final result.
    if (listening) destroyRecognizer()
    if (!speakerReady) {
      destroySpeaker()
    } else {
      runCatching { speaker?.stop() }
    }
    runCatching { abandonAudioFocus() }
    if (error != null) promise.reject(code, error, null) else promise.resolve(result)
  }

  private fun destroyRecognizer() {
    listening = false
    try {
      recognizer?.destroy()
    } catch (_: Exception) {}
    recognizer = null
  }

  private fun destroySpeaker() {
    speakerReady = false
    try {
      speaker?.shutdown()
    } catch (_: Exception) {}
    speaker = null
  }

  private fun ensureRecognizer(context: Context): SpeechRecognizer {
    val offline = runCatching {
      val network = context.getSystemService(Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
      network.getNetworkCapabilities(network.activeNetwork)
        ?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED) != true
    }.getOrDefault(false)
    val local = offline && Build.VERSION.SDK_INT >= 31 &&
      runCatching { SpeechRecognizer.isOnDeviceRecognitionAvailable(context) }.getOrDefault(false)
    if (local != localEngine) destroyRecognizer()
    recognizer?.let { return it }
    if (local && Build.VERSION.SDK_INT >= 31) {
      runCatching { SpeechRecognizer.createOnDeviceSpeechRecognizer(context) }.getOrNull()?.let {
        localEngine = true
        recognizer = it
        return it
      }
    }
    localEngine = false
    check(SpeechRecognizer.isRecognitionAvailable(context))
    return SpeechRecognizer.createSpeechRecognizer(context).also { recognizer = it }
  }

  @android.annotation.TargetApi(33)
  private fun warmRecognizer(context: Context, engine: SpeechRecognizer) {
    // Bind without microphone access. Language availability says nothing about pipe support.
    runCatching {
      val intent = recognitionIntent(defaultLocale(), canSwitchLanguages(), true)
      engine.checkRecognitionSupport(intent, context.mainExecutor, object : RecognitionSupportCallback {
        override fun onSupportResult(recognitionSupport: RecognitionSupport) {}
        override fun onError(error: Int) {}
      })
    }
  }

  private fun ready(session: ListenSession, capturedAt: Long = System.currentTimeMillis()) {
    if (session.ready || session.finishing || activeSession !== session) return
    session.ready = true
    scheduleTimeout(LISTEN_TIMEOUT_MS)
    runCatching {
      appContext.currentActivity?.window?.decorView?.performHapticFeedback(HapticFeedbackConstants.CLOCK_TICK)
    }
    sendEvent("ready", mapOf("sessionId" to (recordingId ?: 0), "capturedAt" to capturedAt.toDouble()))
  }

  private fun inputFailed(session: ListenSession, ignoredStream: Boolean = false) {
    if (activeSession !== session) return
    inputSupport.failed(SystemClock.elapsedRealtime(), ignoredStream)
    finish(null, "ERR_VOICE_SOURCE", "Audio source unavailable")
  }

  private fun endSpeech(session: ListenSession) {
    if (activeSession !== session || pending !== session.promise) return
    if (session.finishing) return
    session.input?.finish()
    session.finishing = true
    scheduleTimeout(FINALIZE_TIMEOUT_MS)
    sendEvent("endOfSpeech", mapOf("sessionId" to (recordingId ?: 0)))
  }

  private fun attachListener(engine: SpeechRecognizer, session: ListenSession) {
    fun current() = recognizer === engine && activeSession === session && pending === session.promise
    engine.setRecognitionListener(object : RecognitionListener {
      private fun best(data: Bundle?) =
        data?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim()

      override fun onReadyForSpeech(params: Bundle?) {
        if (!current()) return
        ready(session)
      }

      override fun onBeginningOfSpeech() {
        if (!current()) return
        ready(session)
        session.started = true
      }

      override fun onRmsChanged(rmsdB: Float) {
        if (!current() || !rmsdB.isFinite()) return
        val now = SystemClock.elapsedRealtime()
        if (now - session.lastMeterAt < 80L) return
        session.lastMeterAt = now
        sendEvent("level", mapOf("value" to ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)))
      }

      override fun onEndOfSpeech() {
        if (!current()) return
        endSpeech(session)
      }

      override fun onPartialResults(data: Bundle?) {
        if (!current()) return
        val text = best(data) ?: return
        if (text.isNotEmpty() && text != session.last) {
          ready(session)
          session.last = text
          sendEvent("partial", mapOf("sessionId" to (recordingId ?: 0), "text" to text))
        }
      }

      override fun onResults(data: Bundle?) {
        if (!current()) return
        session.input?.let { input ->
          if (!input.consumed()) return inputFailed(session, true)
          if (session.manualFinish && !input.delivered()) return inputFailed(session)

        }
        listening = false
        val text = best(data)
        if (text.isNullOrBlank()) return finish(null, "ERR_VOICE_NO_SPEECH", "No speech")
        if (session.input != null) inputSupport.verified(SystemClock.elapsedRealtime())
        if (session.localeRetried && session.locale != "en-IN") {
          preferredEnglish = session.locale
          localeRetryAt = SystemClock.elapsedRealtime() + RETRY_LANGUAGE_MS
        }
        if (!session.candidates) return finish(text)
        val scores = data?.getFloatArray(SpeechRecognizer.CONFIDENCE_SCORES)
        val results = data?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION).orEmpty()
        finish(results.take(5).mapIndexed { index, value ->
          val score = scores?.getOrNull(index)?.takeIf { it in 0f..1f }
          mapOf("text" to value.trim(), "confidence" to score?.toDouble())
        })
      }

      override fun onError(error: Int) {
        if (!current()) return
        if (session.input != null) {
          when (error) {
            SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
              if (session.input?.consumed() == false) return inputFailed(session, true)
            SpeechRecognizer.ERROR_CLIENT -> return inputFailed(session)
            SpeechRecognizer.ERROR_AUDIO, SpeechRecognizer.ERROR_RECOGNIZER_BUSY ->
              inputSupport.failed(SystemClock.elapsedRealtime())
          }
        }
        val languageError =
          error == SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ||
            error == SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED
        if (languageError && !session.started && !session.finishing && session.last.isEmpty()) {
          val retry = when {
            session.switching -> {
              switchRetryAt = SystemClock.elapsedRealtime() + RETRY_LANGUAGE_MS
              session.locale
            }
            session.localeRetried -> null
            session.locale != "en-IN" && session.locale.startsWith("en-") -> {
              preferredEnglish = null
              "en-IN"
            }
            else -> fallbackLocale(session.locale)
          }
          if (retry != null) {
            // Do not splice a second microphone into an utterance already in progress.
            if (session.input != null) return inputFailed(session)
            activeSession = null
            destroyRecognizer()
            main.post {
              if (pending !== session.promise) return@post
              try {
                listen(retry, session.promise, false, session.candidates, retry != session.locale)
              } catch (_: Exception) {
                finish(null, "ERR_VOICE_UNAVAILABLE", "Speech unavailable")
              }
            }
            return
          }
        }
        val (code, message) = mapError(error)
        finish(null, code, message)
      }

      override fun onBufferReceived(buffer: ByteArray?) {}
      override fun onEvent(eventType: Int, params: Bundle?) {}
    })
  }

  private fun mapError(error: Int): Pair<String, String> = when (error) {
    SpeechRecognizer.ERROR_NO_MATCH,
    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "ERR_VOICE_NO_SPEECH" to "No speech detected"
    SpeechRecognizer.ERROR_NETWORK,
    SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
    SpeechRecognizer.ERROR_SERVER -> "ERR_VOICE_NETWORK" to "Network error"
    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "ERR_VOICE_BUSY" to "Recognizer busy"
    SpeechRecognizer.ERROR_AUDIO -> "ERR_VOICE_AUDIO" to "Microphone error"
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "ERR_VOICE_PERMISSION" to "Microphone permission required"
    SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE,
    SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED -> "ERR_VOICE_LANGUAGE" to "Language pack unavailable"
    else -> "ERR_VOICE_ERROR" to "Recognition failed"
  }

  private fun listen(
    locale: String,
    promise: Promise,
    switching: Boolean,
    candidates: Boolean = false,
    localeRetried: Boolean = false
  ) {
    val context = requireNotNull(appContext.reactContext)
    val engine = ensureRecognizer(context)
    val cached = preferredEnglish?.takeIf {
      !localeRetried && locale == "en-IN" && it == fallbackLocale(locale) &&
        SystemClock.elapsedRealtime() < localeRetryAt
    }
    val language = cached ?: locale
    val session = ListenSession(
      promise, language, switching, candidates, localeRetried
    )
    activeSession = session
    attachListener(engine, session)
    listening = true
    scheduleTimeout(READY_TIMEOUT_MS)
    val intent = recognitionIntent(language, switching, candidates)
    val buffered = candidates && Build.VERSION.SDK_INT >= 33 && inputSupport.canAttempt(
      runCatching { Settings.Secure.getString(context.contentResolver, "voice_recognition_service") }.getOrNull(),
      SystemClock.elapsedRealtime()
    )
    if (!buffered) {
      engine.startListening(intent)
      return
    }
    val source = runCatching { VoiceInput() }.getOrNull()
    if (source == null) {
      inputSupport.failed(SystemClock.elapsedRealtime())
      engine.startListening(intent)
      return
    }
    session.input = source
    source.attach(intent)
    source.start(
      onStarted = { at ->
        main.post {
          if (activeSession !== session) return@post
          try {
            engine.startListening(intent)
            ready(session, at)
          } catch (_: Exception) {
            inputFailed(session)
          }
        }
      },
      onFailure = {
        main.post {
          if (activeSession !== session) return@post
          if (session.ready) {
            inputFailed(session, !source.consumed())
          } else {
            // Recorder creation failed before capture. Continue with the system microphone.
            source.close()
            session.input = null
            inputSupport.failed(SystemClock.elapsedRealtime())
            try {
              engine.startListening(recognitionIntent(language, switching, candidates))
            } catch (_: Exception) {
              inputFailed(session)
            }
          }
        }
      }
    )
  }

  private fun recognitionIntent(language: String, switching: Boolean, candidates: Boolean) =
    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
      if (candidates) putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
      if (switching && Build.VERSION.SDK_INT >= 34) {
        val languages = arrayListOf("en-IN", "hi-IN")
        putExtra(RecognizerIntent.EXTRA_ENABLE_LANGUAGE_SWITCH, RecognizerIntent.LANGUAGE_SWITCH_BALANCED)
        putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_DETECTION_ALLOWED_LANGUAGES, languages)
        putStringArrayListExtra(RecognizerIntent.EXTRA_LANGUAGE_SWITCH_ALLOWED_LANGUAGES, languages)
      }
    }

  private fun ensureSpeaker(onReady: () -> Unit) {
    if (speaker != null && speakerReady) {
      onReady()
      return
    }
    val context = requireNotNull(appContext.reactContext)
    var created: TextToSpeech? = null
    created = TextToSpeech(context) { status ->
      main.post {
        if (created == null || speaker !== created) return@post
        if (status != TextToSpeech.SUCCESS) {
          finish(null, "ERR_VOICE_LOCAL_TTS", "Local voice unavailable")
          return@post
        }
        speakerReady = true
        try {
          onReady()
        } catch (_: Exception) {
          destroySpeaker()
          finish(null, "ERR_VOICE_LOCAL_TTS", "Local voice unavailable")
        }
      }
    }
    speaker = created
  }

  private fun pickLocalVoice(engine: TextToSpeech, target: Locale): Boolean {
    fun verified() = engine.voice?.let {
      !it.isNetworkConnectionRequired && it.locale.language == target.language
    } == true
    if (verified()) return true
    val local = engine.voices?.firstOrNull {
      !it.isNetworkConnectionRequired &&
        it.locale.language == target.language &&
        (it.locale.country.isEmpty() || it.locale.country.equals(target.country, ignoreCase = true))
    } ?: engine.voices?.firstOrNull {
      !it.isNetworkConnectionRequired && it.locale.language == target.language
    }
    return local != null && engine.setVoice(local) == TextToSpeech.SUCCESS && verified()
  }

  // Only reopen the microphone after local readback has actually finished.
  private fun speak(text: String, locale: String, promise: Promise) {
    ensureSpeaker {
      if (pending !== promise) return@ensureSpeaker
      val engine = speaker ?: return@ensureSpeaker
      val target = Locale.forLanguageTag(locale)
      if (engine.setLanguage(target) < 0 || !pickLocalVoice(engine, target)) {
        finish(null, "ERR_VOICE_LOCAL_TTS", "Local voice unavailable")
        return@ensureSpeaker
      }
      val requestId = (++utterance).toString()
      engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
        override fun onStart(id: String?) {
          main.post { if (id == requestId && pending === promise) scheduleTimeout(TTS_TIMEOUT_MS) }
        }
        override fun onDone(id: String?) {
          main.post { if (id == requestId && pending === promise) finish("done") }
        }
        @Suppress("OVERRIDE_DEPRECATION")
        override fun onError(id: String?) {
          main.post { if (id == requestId && pending === promise) finish(null, "ERR_VOICE_TTS", "Readback failed") }
        }
      })
      if (engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, requestId) == TextToSpeech.ERROR) {
        finish(null, "ERR_VOICE_TTS", "Readback failed")
      }
    }
  }

  companion object {
    private const val RETRY_LANGUAGE_MS = 60 * 60 * 1000L
    private const val READY_TIMEOUT_MS = 5000L
    private const val LISTEN_TIMEOUT_MS = 18000L
    private const val FINALIZE_TIMEOUT_MS = 5000L
    private const val TTS_TIMEOUT_MS = 15000L
  }
}
