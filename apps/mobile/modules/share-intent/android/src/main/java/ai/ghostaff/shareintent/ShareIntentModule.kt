package ai.ghostaff.shareintent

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
// runs comes through onNewIntent and is announced with `onShare`.
class ShareIntentModule : Module() {
  private var pending: Intent? = null
  // The intent last handed over: an activity made again (back, then opened) keeps the one it was started with.
  private var taken: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("ShareIntent")
    Events("onShare")

    AsyncFunction("take") {
      val intent = pending ?: appContext.currentActivity?.intent
      pending = null
      if (intent == null || intent === taken || !isShare(intent)) {
        null
      } else {
        taken = intent
        read(intent)
      }
    }

    OnNewIntent { intent ->
      if (isShare(intent)) {
        pending = intent
        sendEvent("onShare", emptyMap<String, Any>())
      }
    }
  }

  private fun isShare(intent: Intent) = intent.action == Intent.ACTION_SEND || intent.action == Intent.ACTION_SEND_MULTIPLE

  private fun read(intent: Intent): Map<String, Any> {
    val context = appContext.reactContext ?: throw IllegalStateException("no context")
    val dir = File(context.cacheDir, "shared")
    // One share at a time: the one before it has been sent or put away.
    dir.deleteRecursively()
    val files = streams(intent).take(MAX_FILES).mapNotNull { uri ->
      val resolver = context.contentResolver
      val name = displayName(uri) ?: "archivo"
      val mediaType = resolver.getType(uri) ?: intent.type ?: "application/octet-stream"
      val target = File(File(dir, UUID.randomUUID().toString()).apply { mkdirs() }, safe(name))
      val input = resolver.openInputStream(uri) ?: return@mapNotNull null
      input.use { i -> target.outputStream().use { o -> i.copyTo(o) } }
      mapOf("uri" to Uri.fromFile(target).toString(), "mediaType" to mediaType, "name" to name, "size" to target.length().toDouble())
    }
    val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
    val subject = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty()
    // A page shared from a browser: its title as subject, its address as text.
    val words = if (subject.isNotEmpty() && !text.contains(subject)) listOf(subject, text).filter { it.isNotEmpty() }.joinToString("\n") else text
    return mapOf("text" to words, "files" to files)
  }

  @Suppress("DEPRECATION")
  private fun streams(intent: Intent): List<Uri> =
    if (intent.action == Intent.ACTION_SEND_MULTIPLE) {
      (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM)) ?: emptyList()
    } else {
      listOfNotNull(if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra(Intent.EXTRA_STREAM))
    }

  private fun displayName(uri: Uri): String? {
    if (uri.scheme == "file") return uri.lastPathSegment
    val resolver = appContext.reactContext?.contentResolver ?: return null
    return resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
      if (c.moveToFirst()) c.getString(0) else null
    }
  }

  private fun safe(name: String) = name.replace(Regex("[/\\\\\\u0000]"), "_").take(120).ifEmpty { "archivo" }

  companion object {
    /** As many as the chat's preview and the engine take in one go. */
    const val MAX_FILES = 10
  }
}
