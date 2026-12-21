package ai.ghostaff.shareintent

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

// What another app shares into Ghostaff (share-sheet.md, Android): the intent filters on the main
// activity (app.config.ts) open the app with ACTION_SEND or ACTION_SEND_MULTIPLE. `take` hands the
// shared text and files to JS once, each file copied into the cache: the sharing app's permission to
// read its content:// address ends with the activity that got it. A share that arrives while the app
// runs comes through onNewIntent and is announced with `onShare`. What can't be copied (too big, past
// the tenth, unreadable, or an address inside Ghostaff itself) is named in `refused`, never dropped.
class ShareIntentModule : Module() {
  private val lock = Any()
  private var pending: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("ShareIntent")
    Events("onShare")

    AsyncFunction("take") {
      val intent = synchronized(lock) { pending.also { pending = null } } ?: launchShare()
      if (intent == null) null else read(intent)
    }

    OnNewIntent { intent ->
      if (isShare(intent)) {
        synchronized(lock) { pending = intent }
        sendEvent("onShare", emptyMap<String, Any>())
      }
    }
  }

  /**
   * The share the activity was started with, once: it is emptied as it is taken, so a JS reload or
   * the activity made again doesn't offer it twice. Opened again from Recents, Android hands the
   * old intent back: that is no new share.
   */
  private fun launchShare(): Intent? {
    val activity = appContext.currentActivity ?: return null
    return synchronized(lock) {
      val intent = activity.intent
      if (intent == null || !isShare(intent) || intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) {
        null
      } else {
        activity.intent = Intent(intent).apply { action = null }
        intent
      }
    }
  }

  private fun isShare(intent: Intent) = intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE

  private fun read(intent: Intent): Map<String, Any> {
    val context = appContext.reactContext ?: throw IllegalStateException("no context")
    // Each share in a folder of its own; those before it have been sent or put away.
    val root = File(context.cacheDir, "shared")
    root.listFiles()?.forEach { it.deleteRecursively() }
    val dir = File(root, UUID.randomUUID().toString())
    val files = mutableListOf<Map<String, Any>>()
    val refused = mutableListOf<String>()
    for ((i, uri) in streams(intent).withIndex()) {
      val name = displayName(context, uri) ?: "archivo"
      if (i >= MAX_FILES) {
        refused.add(name)
        continue
      }
      val copied = try {
        copy(context, uri, name, File(dir, i.toString()), intent.type)
      } catch (e: Exception) {
        null
      }
      if (copied == null) refused.add(name) else files.add(copied)
    }
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty()
    // A page shared from a browser: its title as subject, its address as text.
    val words = if (subject.isNotEmpty() && !text.contains(subject)) listOf(subject, text).filter { it.isNotEmpty() }.joinToString("\n") else text
    return mapOf("text" to words, "files" to files, "refused" to refused)
  }

  /** The file copied into `dir`, or null when it may not or cannot be: not another app's, or over the limit. */
  private fun copy(context: Context, uri: Uri, name: String, dir: File, sharedType: String?): Map<String, Any>? {
    if (!fromAnotherApp(context, uri)) return null
    val resolver = context.contentResolver
    val mediaType = resolver.getType(uri) ?: sharedType ?: "application/octet-stream"
    // A photo is shrunk in the app before it goes, so it may come bigger than a file may.
    val limit = if (mediaType.startsWith("image/")) MAX_PHOTO_BYTES else MAX_BYTES
    val known = sizeOf(resolver, uri)
    if (known != null && known > limit) return null
    dir.mkdirs()
    val target = File(dir, safe(name))
    val input = resolver.openInputStream(uri) ?: return null
    input.use { i ->
      target.outputStream().use { o ->
        // Stops at the limit, for a provider that didn't say its size.
        val buffer = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
          val n = i.read(buffer)
          if (n < 0) break
          total += n
          if (total > limit) {
            target.delete()
            return null
          }
          o.write(buffer, 0, n)
        }
      }
    }
    return mapOf("uri" to Uri.fromFile(target).toString(), "mediaType" to mediaType, "name" to name, "size" to target.length().toDouble())
  }

  /**
   * Only another app's content:// address: a file:// one, or a provider of Ghostaff's own, would
   * read Ghostaff's private files (its session) with its own permission and offer them to send.
   */
  private fun fromAnotherApp(context: Context, uri: Uri): Boolean {
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) return false
    val authority = uri.authority ?: return false
    val owner = context.packageManager.resolveContentProvider(authority, 0)?.packageName
    return owner != context.packageName
  }

  @Suppress("DEPRECATION")
  private fun streams(intent: Intent): List<Uri> =
    if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
      (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)) ?: emptyList()
    } else {
      listOfNotNull(if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra(Intent.EXTRA_STREAM))
    }

  private fun displayName(context: Context, uri: Uri): String? =
    try {
      context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) c.getString(0) else null
      } ?: uri.lastPathSegment
    } catch (e: Exception) {
      uri.lastPathSegment
    }

  private fun sizeOf(resolver: ContentResolver, uri: Uri): Long? =
    try {
      resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
        if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else null
      }
    } catch (e: Exception) {
      null
    }

  private fun safe(name: String): String {
    val clean = name.replace(Regex("[/\\\\\\u0000]"), "_").take(120)
    return if (clean.isBlank() || clean == "." || clean == "..") "archivo" else clean
  }

  companion object {
    /** As many as the chat's preview and the engine take in one go. */
    const val MAX_FILES = 10

    /** A chat's limit for one file (MAX_CHAT_FILE_BYTES). */
    const val MAX_BYTES = 25L * 1024 * 1024

    /** A photo, before the app shrinks it to 2,048 px. */
    const val MAX_PHOTO_BYTES = 100L * 1024 * 1024
  }
}
