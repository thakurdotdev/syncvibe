package expo.modules.incomingshare

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Process
import android.provider.OpenableColumns
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File

class IncomingShareModule : Module() {
  private var pending: Intent? = null

  private fun Intent.isShare() = (action == Intent.ACTION_SEND || action == Intent.ACTION_SEND_MULTIPLE || action == OPEN_CHAT) &&
    flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY == 0

  override fun definition() = ModuleDefinition {
    Name("IncomingShare")
    Events("share")

    AsyncFunction("updateShortcuts") Coroutine { ids: List<String>, names: List<String>, avatars: List<String> ->
      val context = requireNotNull(appContext.reactContext)
      val generation = nextShortcutGeneration()
      withContext(Dispatchers.IO) {
        updateShortcuts(context, ids, names, avatars, generation)
      }
    }

    OnNewIntent { intent ->
      if (intent.isShare()) {
        pending = intent
        sendEvent("share", emptyMap<String, Any>())
      }
    }

    AsyncFunction("take") Coroutine { limit: Int, maxBytes: Int ->
      val intent = withContext(Dispatchers.Main.immediate) {
        val launch = appContext.currentActivity?.intent
        val next = (pending ?: launch?.takeIf { it.isShare() })?.let { Intent(it) }
        pending = null
        // Don't replay a launch share when the JS tree remounts.
        if (launch?.isShare() == true) launch.action = Intent.ACTION_MAIN
        next
      } ?: return@Coroutine null
      val context = requireNotNull(appContext.reactContext)
      val shortcut = intent.getStringExtra(Intent.EXTRA_SHORTCUT_ID).orEmpty()
      if (intent.action == OPEN_CHAT) {
        mapOf("open" to shortcut)
      } else {
        withContext(Dispatchers.IO) { readShare(context, intent, limit, maxBytes) } +
          mapOf("shortcut" to shortcut)
      }
    }
  }

  @Suppress("DEPRECATION")
  private fun readShare(context: Context, intent: Intent, limit: Int, maxBytes: Int): Map<String, Any> {
    val clip = intent.clipData
    val streams = if (intent.hasExtra(Intent.EXTRA_STREAM)) {
      if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
        requireNotNull(intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM))
      } else {
        listOf(requireNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)))
      }
    } else {
      List(clip?.itemCount ?: 0) { clip?.getItemAt(it)?.uri }.filterNotNull()
    }
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
      ?: intent.getCharSequenceArrayListExtra(Intent.EXTRA_TEXT)?.joinToString("\n")
      ?: (0 until (clip?.itemCount ?: 0)).mapNotNull { clip?.getItemAt(it)?.text }.joinToString("\n")
    if (streams.size > limit) return mapOf("error" to "Share up to $limit files at a time.")

    val copies = mutableListOf<File>()
    try {
      val files = streams.mapIndexed { index, uri ->
        val resolver = context.contentResolver
        // Only accept explicit read grants from other apps. Never open a supplied file path.
        require(uri.scheme == "content" && context.checkUriPermission(
          uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION
        ) == PackageManager.PERMISSION_GRANTED)
        val provider = context.packageManager.resolveContentProvider(requireNotNull(uri.authority), 0)
        require(provider?.applicationInfo?.uid != Process.myUid())
        val name = runCatching {
          resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
            if (it.moveToFirst()) it.getString(0) else null
          }
        }.getOrNull()?.substringAfterLast('/')?.substringAfterLast('\\')?.takeIf { it.isNotBlank() }
          ?: "attachment-${index + 1}"
        val mime = resolver.getType(uri) ?: intent.type.orEmpty()
        val file = File.createTempFile("incoming-", null, context.cacheDir)
        copies.add(file)
        // Providers can omit or misreport the size, so enforce the ceiling while streaming.
        requireNotNull(resolver.openInputStream(uri)).use { input ->
          file.outputStream().use { output ->
            val buffer = ByteArray(65536)
            var total = 0L
            while (true) {
              val count = input.read(buffer)
              if (count < 0) break
              total += count
              if (total > maxBytes) {
                copies.forEach { it.delete() }
                return mapOf("error" to "$name is too large to share.")
              }
              output.write(buffer, 0, count)
            }
          }
        }
        mapOf("uri" to Uri.fromFile(file).toString(), "name" to name, "mimeType" to mime, "size" to file.length())
      }
      return mapOf("text" to text, "files" to files)
    } catch (error: Exception) {
      copies.forEach { it.delete() }
      throw error
    }
  }
}
