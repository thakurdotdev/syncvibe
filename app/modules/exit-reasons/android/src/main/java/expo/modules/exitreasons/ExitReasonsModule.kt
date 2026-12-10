package expo.modules.exitreasons

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Process
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean

private const val PREFS = "syncvibe.exit-reasons"
private const val JS_ERROR = "js-error"
private const val ANDROID_CRASH_PID = "android-crash-pid"
private const val ANDROID_CRASH_AT = "android-crash-at"
private const val ANDROID_CRASH_TRACE = "android-crash-trace"
private const val CRASH_MATCH_WINDOW_MS = 60_000L
private val crashHandlerInstalled = AtomicBoolean(false)
/** Enough of an ANR's thread dump to see where the main thread was stuck. */
private const val MAX_TRACE_CHARS = 12_000

/**
 * Why the app's process last ended, from Android's own records (API 30+): a crash, a native
 * crash, an ANR, a low-memory kill. Plus a fatal JS error, kept synchronously as the app goes
 * down (there's no time for anything async then). Read on the next launch and sent to the server.
 */
class ExitReasonsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ExitReasons")

    OnCreate {
      appContext.reactContext?.applicationContext?.let(::installCrashHandler)
    }

    AsyncFunction("recent") { since: Double ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return@AsyncFunction emptyList<Map<String, Any?>>()
      val context = appContext.reactContext ?: return@AsyncFunction emptyList<Map<String, Any?>>()
      val manager = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
      manager.getHistoricalProcessExitReasons(context.packageName, 0, 16)
        .filter { it.timestamp > since.toLong() }
        .map { info ->
          mapOf(
            "reason" to reasonName(info.reason),
            "description" to info.description,
            "at" to info.timestamp.toDouble(),
            "importance" to info.importance,
            "pssKb" to info.pss.toDouble(),
            "rssKb" to info.rss.toDouble(),
            "trace" to when (info.reason) {
              ApplicationExitInfo.REASON_CRASH -> androidCrashTrace(context, info)
              ApplicationExitInfo.REASON_ANR -> anrTrace(info)
              else -> null
            },
          )
        }
    }

    Function("rememberJsError") { json: String ->
      prefs()?.edit()?.putString(JS_ERROR, json)?.commit()
      Unit
    }

    AsyncFunction("takeJsError") {
      val prefs = prefs() ?: return@AsyncFunction null
      val json = prefs.getString(JS_ERROR, null)
      if (json != null) prefs.edit().remove(JS_ERROR).apply()
      json
    }
  }

  private fun prefs() = appContext.reactContext?.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  private fun installCrashHandler(context: Context) {
    val previous = Thread.getDefaultUncaughtExceptionHandler() ?: return
    if (!crashHandlerInstalled.compareAndSet(false, true)) return
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    Thread.setDefaultUncaughtExceptionHandler { thread, error ->
      try {
        // Exception messages can contain app data. Keep only class names and stack frames.
        val trace = buildString {
          var cause: Throwable? = error
          for (depth in 0 until 5) {
            val current = cause ?: break
            if (depth > 0) append("Caused by: ")
            appendLine(current.javaClass.name)
            for (frame in current.stackTrace.take(16)) appendLine("    at $frame")
            cause = current.cause
          }
        }.take(MAX_TRACE_CHARS)
        prefs.edit()
          .putInt(ANDROID_CRASH_PID, Process.myPid())
          .putLong(ANDROID_CRASH_AT, System.currentTimeMillis())
          .putString(ANDROID_CRASH_TRACE, trace)
          .commit()
      } catch (_: Throwable) {
        // Android still needs to handle the original exception if saving fails.
      } finally {
        previous.uncaughtException(thread, error)
      }
    }
  }

  private fun androidCrashTrace(context: Context, info: ApplicationExitInfo): String? {
    val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    if (info.pid != prefs.getInt(ANDROID_CRASH_PID, -1)) return null
    val elapsed = info.timestamp - prefs.getLong(ANDROID_CRASH_AT, 0)
    if (elapsed !in 0..CRASH_MATCH_WINDOW_MS) return null
    return prefs.getString(ANDROID_CRASH_TRACE, null)
  }

  /** An ANR comes with a text thread dump; a native crash's trace is binary, so it's left out. */
  private fun anrTrace(info: ApplicationExitInfo): String? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || info.reason != ApplicationExitInfo.REASON_ANR) {
      return null
    }
    return try {
      info.traceInputStream?.bufferedReader()?.use { reader ->
        val buffer = CharArray(MAX_TRACE_CHARS)
        val read = reader.read(buffer)
        if (read > 0) String(buffer, 0, read) else null
      }
    } catch (_: Exception) {
      null
    }
  }

  private fun reasonName(reason: Int) = when (reason) {
    1 -> "exit-self"
    2 -> "signaled"
    3 -> "low-memory"
    4 -> "crash"
    5 -> "crash-native"
    6 -> "anr"
    7 -> "initialization-failure"
    8 -> "permission-change"
    9 -> "excessive-resource-usage"
    10 -> "user-requested"
    11 -> "user-stopped"
    12 -> "dependency-died"
    13 -> "other"
    14 -> "freezer"
    15 -> "package-state-change"
    16 -> "package-updated"
    else -> "unknown"
  }
}
