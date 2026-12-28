package expo.modules.incomingshare

import android.app.Person
import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.drawable.Icon
import android.os.Build
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger

internal const val OPEN_CHAT = "syncvibe.action.OPEN_CHAT"
private const val PREFIX = "chat-"
private const val CACHE_DIR = "shortcut-avatars"
private const val TIMEOUT_MS = 5000
private const val MAX_AVATAR_BYTES = 2 * 1024 * 1024
private const val MAX_REDIRECTS = 3
// Adaptive icons use a 108dp canvas with the central 72dp visible; 2x gives crisp contact avatars.
private const val CANVAS_SIZE = 216
private const val VISIBLE_SIZE = 144
// Slight bleed past the 36px resting inset avoids hairline dark edges on rounded masks without noticeable zoom.
private const val AVATAR_INSET = (CANVAS_SIZE - VISIBLE_SIZE) / 2 - 4

private val shortcutGeneration = AtomicInteger(0)
private val shortcutLock = Any()

internal fun nextShortcutGeneration(): Int = shortcutGeneration.incrementAndGet()

private fun initials(context: Context, name: String): Icon {
  val bitmap = Bitmap.createBitmap(CANVAS_SIZE, CANVAS_SIZE, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(bitmap)
  val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  canvas.drawColor(context.getColor(android.R.color.background_dark))
  paint.color = context.getColor(android.R.color.primary_text_dark)
  paint.textAlign = Paint.Align.CENTER
  paint.textSize = 68f
  val letter = name.trim().takeIf { it.isNotEmpty() }
    ?.let { String(Character.toChars(it.codePointAt(0))).uppercase() }
    ?: "?"
  val center = CANVAS_SIZE / 2f
  canvas.drawText(letter, center, center - (paint.ascent() + paint.descent()) / 2, paint)
  return Icon.createWithAdaptiveBitmap(bitmap)
}

private fun adaptiveAvatar(context: Context, source: Bitmap): Icon {
  val output = Bitmap.createBitmap(CANVAS_SIZE, CANVAS_SIZE, Bitmap.Config.ARGB_8888)
  val canvas = Canvas(output)
  canvas.drawColor(context.getColor(android.R.color.background_dark))
  val side = minOf(source.width, source.height)
  val left = (source.width - side) / 2
  val top = (source.height - side) / 2
  val src = Rect(left, top, left + side, top + side)
  val dst = Rect(AVATAR_INSET, AVATAR_INSET, CANVAS_SIZE - AVATAR_INSET, CANVAS_SIZE - AVATAR_INSET)
  val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  canvas.drawBitmap(source, src, dst, paint)
  source.recycle()
  return Icon.createWithAdaptiveBitmap(output)
}

private fun sha256(value: String): String {
  val bytes = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
  return bytes.joinToString("") { "%02x".format(it) }
}

private fun decodeSampled(bytes: ByteArray): Bitmap? {
  val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
  BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
  if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
  var sample = 1
  while (bounds.outWidth / sample >= VISIBLE_SIZE * 2 && bounds.outHeight / sample >= VISIBLE_SIZE * 2) {
    sample *= 2
  }
  val options = BitmapFactory.Options().apply { inSampleSize = sample }
  return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
}

private fun downloadHttpsBytes(initialUrl: String): ByteArray? {
  var current = runCatching { URL(initialUrl) }.getOrNull() ?: return null
  repeat(MAX_REDIRECTS + 1) {
    if (current.protocol != "https") return null
    var connection: HttpURLConnection? = null
    try {
      connection = (current.openConnection() as? HttpURLConnection) ?: return null
      connection.instanceFollowRedirects = false
      connection.connectTimeout = TIMEOUT_MS
      connection.readTimeout = TIMEOUT_MS
      val code = connection.responseCode
      if (code in 300..399) {
        val location = connection.getHeaderField("Location") ?: return null
        current = URL(current, location)
        return@repeat
      }
      if (code !in 200..299) return null
      return connection.inputStream.use { input ->
        val output = ByteArrayOutputStream()
        val buffer = ByteArray(16384)
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          if (output.size() + count > MAX_AVATAR_BYTES) return null
          output.write(buffer, 0, count)
        }
        output.toByteArray()
      }
    } catch (_: Exception) {
      return null
    } finally {
      connection?.disconnect()
    }
  }
  return null
}

private fun loadAvatarBitmap(url: String, cacheDir: File, key: String, generation: Int): Bitmap? {
  if (!url.startsWith("https://")) return null
  val file = File(cacheDir, key)
  if (file.isFile && file.length() in 1..MAX_AVATAR_BYTES) {
    val cached = runCatching { decodeSampled(file.readBytes()) }.getOrNull()
    if (cached != null) return cached
    file.delete()
  }
  if (shortcutGeneration.get() != generation) return null
  val bytes = downloadHttpsBytes(url) ?: return null
  val bitmap = runCatching { decodeSampled(bytes) }.getOrNull() ?: return null
  // Only persist after decoding succeeds, and skip writing if a newer update (e.g. sign-out) already ran.
  synchronized(shortcutLock) {
    if (shortcutGeneration.get() == generation) {
      runCatching {
        if (!cacheDir.exists()) cacheDir.mkdirs()
        val temp = File(cacheDir, "$key.tmp")
        temp.writeBytes(bytes)
        if (!temp.renameTo(file)) {
          file.delete()
          if (!temp.renameTo(file)) temp.delete()
        }
      }
    }
  }
  return bitmap
}

private fun pruneCache(cacheDir: File, keep: Set<String>) {
  if (!cacheDir.exists()) return
  cacheDir.listFiles()?.forEach { entry ->
    if (entry.name !in keep) entry.delete()
  }
}

internal fun updateShortcuts(
  context: Context,
  ids: List<String>,
  names: List<String>,
  avatars: List<String>,
  generation: Int = nextShortcutGeneration(),
) {
  if (Build.VERSION.SDK_INT < 29) return
  val manager = context.getSystemService(ShortcutManager::class.java) ?: return
  val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
  val cacheDir = File(context.cacheDir, CACHE_DIR)
  val initialOthers = manager.dynamicShortcuts.filterNot { it.id.startsWith(PREFIX) }
  val wanted = ids.take((manager.maxShortcutCountPerActivity - initialOthers.size).coerceAtLeast(0))
  val activeKeys = mutableSetOf<String>()

  val icons = wanted.mapIndexed { rank, id ->
    if (shortcutGeneration.get() != generation) return
    val name = names.getOrNull(rank).orEmpty()
    val url = avatars.getOrNull(rank).orEmpty()
    val bitmap = if (url.startsWith("https://")) {
      val key = sha256(url)
      activeKeys.add(key)
      loadAvatarBitmap(url, cacheDir, key, generation)
    } else {
      null
    }
    bitmap?.let { adaptiveAvatar(context, it) } ?: initials(context, name)
  }

  // Re-read and apply under one lock so an older IO download can never overwrite a sign-out clear.
  synchronized(shortcutLock) {
    if (shortcutGeneration.get() != generation) return
    val existing = manager.dynamicShortcuts
    val others = existing.filterNot { it.id.startsWith(PREFIX) }
    val finalWanted = wanted.take((manager.maxShortcutCountPerActivity - others.size).coerceAtLeast(0))
    val stale = existing.map { it.id }.filter { it.startsWith(PREFIX) && it !in finalWanted }
    if (stale.isNotEmpty()) {
      manager.removeDynamicShortcuts(stale)
      if (Build.VERSION.SDK_INT >= 30) manager.removeLongLivedShortcuts(stale)
    }
    pruneCache(cacheDir, if (finalWanted.isEmpty()) emptySet() else activeKeys)
    if (finalWanted.isEmpty()) return
    val shortcuts = finalWanted.mapIndexed { rank, id ->
      val name = names.getOrNull(rank).orEmpty()
      val icon = icons[rank]
      val intent = Intent(launch).setAction(OPEN_CHAT).putExtra(Intent.EXTRA_SHORTCUT_ID, id)
      val builder = ShortcutInfo.Builder(context, id)
        .setShortLabel(name)
        .setIcon(icon)
        .setIntent(intent)
        .setCategories(setOf("syncvibe.category.CHAT"))
        .setRank(rank)
        .setPerson(Person.Builder().setName(name).setKey(id).setIcon(icon).build())
      if (Build.VERSION.SDK_INT >= 30) builder.setLongLived(true)
      builder.build()
    }
    manager.setDynamicShortcuts(others + shortcuts)
  }
}
