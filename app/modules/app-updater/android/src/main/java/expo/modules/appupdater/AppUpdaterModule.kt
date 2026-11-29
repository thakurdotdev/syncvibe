package expo.modules.appupdater

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.security.MessageDigest

private const val APK_MIME_TYPE = "application/vnd.android.package-archive"
private const val UPDATES_DIR = "updates"
private const val HASH_BUFFER_BYTES = 64 * 1024

private class UpdateFileMissingException :
  CodedException(message = "The downloaded update is no longer on this device")

/**
 * Where the update's APK goes, whether it is the right file, and handing it to Android's installer.
 *
 * The app downloads the APK itself (stores/appUpdateStore, expo-file-system) into its own files
 * folder. It used Android's DownloadManager until 1.34.0, but on some phones (Android 17 among
 * them) the system kept those downloads queued and never started them, while the same link
 * downloaded fine in a browser. Hashing reads the file through one small buffer: nothing here
 * loads the APK into memory.
 */
class AppUpdaterModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("AppUpdater")

    // A file:// address for expo-file-system to download the APK to: in the app's own files
    // folder, which it may write to, and which the installer reads through this module's provider.
    AsyncFunction("apkUri") { version: String ->
      Uri.fromFile(apkFile(version)).toString()
    }

    AsyncFunction("verify") Coroutine { version: String, sha256: String?, size: Long? ->
      withContext(Dispatchers.IO) { verifyApk(version, sha256, size) }
    }

    AsyncFunction("canInstall") { ->
      Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()
    }

    AsyncFunction("openInstallSettings") { ->
      val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
      } else {
        Intent(Settings.ACTION_SECURITY_SETTINGS)
      }
      appContext.throwingActivity.startActivity(intent)
    }

    AsyncFunction("install") { version: String ->
      val file = apkFile(version)
      if (!file.isFile) throw UpdateFileMissingException()
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.appupdater.provider", file)
      val intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, APK_MIME_TYPE)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      // Not for result: nothing waits on the installer, and it may kill this process on success.
      appContext.throwingActivity.startActivity(intent)
    }

    AsyncFunction("cleanup") Coroutine { ->
      withContext(Dispatchers.IO) {
        updatesDir().listFiles()?.forEach { it.delete() }
        // Where 1.34.0 and before had DownloadManager put them, and any of its downloads still
        // queued: a stuck one would otherwise wait in the system's list for good.
        context.getExternalFilesDir(UPDATES_DIR)?.deleteRecursively()
        // A phone whose download service is off or broken can throw here: nothing to clear then.
        runCatching { removeSystemDownloads() }
      }
      Unit
    }
  }

  private fun updatesDir(): File = File(context.filesDir, UPDATES_DIR).apply { mkdirs() }

  private fun apkName(version: String) =
    "SyncVibe-${version.replace(Regex("[^0-9A-Za-z._-]"), "_")}.apk"

  private fun apkFile(version: String) = File(updatesDir(), apkName(version))

  /** This app's downloads in the system's DownloadManager, from versions that used it. */
  private fun removeSystemDownloads() {
    val downloadManager = context.getSystemService(Context.DOWNLOAD_SERVICE) as? DownloadManager ?: return
    val ids = mutableListOf<Long>()
    downloadManager.query(DownloadManager.Query())?.use { cursor ->
      val column = cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_ID)
      while (cursor.moveToNext()) ids.add(cursor.getLong(column))
    }
    if (ids.isNotEmpty()) downloadManager.remove(*ids.toLongArray())
  }

  private fun verifyApk(version: String, sha256: String?, size: Long?): String {
    val file = apkFile(version)
    if (!file.isFile) return "missing"
    if (size != null && file.length() != size) return "size"
    if (!sha256.isNullOrBlank() && !sha256Of(file).equals(sha256.trim(), ignoreCase = true)) {
      return "checksum"
    }
    return checkInstallable(file)
  }

  private fun sha256Of(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(HASH_BUFFER_BYTES)
    file.inputStream().use { input ->
      while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        digest.update(buffer, 0, read)
      }
    }
    return digest.digest().joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
  }

  /**
   * The cases where Android's installer would only say "App not installed", found early so the app
   * can say why. A device that can't report something is let through: the installer still enforces it.
   */
  @Suppress("DEPRECATION")
  private fun checkInstallable(file: File): String {
    val packageManager = context.packageManager
    val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      PackageManager.GET_SIGNATURES
    }
    val archive = packageManager.getPackageArchiveInfo(file.absolutePath, flags) ?: return "corrupt"
    if (archive.packageName != context.packageName) return "wrong-package"

    val installed = packageManager.getPackageInfo(context.packageName, flags)
    if (versionCodeOf(archive) < versionCodeOf(installed)) return "downgrade"

    val archiveSigners = signersOf(archive)
    val installedSigners = signersOf(installed)
    if (!archiveSigners.isNullOrEmpty() && !installedSigners.isNullOrEmpty() &&
      archiveSigners.intersect(installedSigners).isEmpty()
    ) {
      return "wrong-signature"
    }
    return "ok"
  }

  @Suppress("DEPRECATION")
  private fun versionCodeOf(info: PackageInfo): Long =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()

  @Suppress("DEPRECATION")
  private fun signersOf(info: PackageInfo): Set<String>? {
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signing = info.signingInfo ?: return null
      if (signing.hasMultipleSigners()) signing.apkContentsSigners else signing.signingCertificateHistory
    } else {
      info.signatures
    }
    return signatures?.map { it.toCharsString() }?.toSet()
  }
}
