package expo.modules.videoencoder

import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

// Собирает финальный ролик через Media3 Transformer: encode склеивает
// кадры-картинки в mp4 без звука (каждый кадр держится secondsPerImage
// секунд), mux накладывает на готовый mp4 музыкальную дорожку.
@androidx.annotation.OptIn(UnstableApi::class)
class VideoEncoderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VideoEncoder")

    AsyncFunction("encode") { imagePaths: List<String>, secondsPerImage: Double, _: Int, _: Int, outputPath: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("E_ENCODE", "Application context is not available", null)
        return@AsyncFunction
      }
      if (imagePaths.isEmpty()) {
        promise.reject("E_ENCODE", "No images to encode", null)
        return@AsyncFunction
      }

      val out = stripScheme(outputPath)
      File(out).delete()
      val durationMs = (secondsPerImage * 1000).toLong()

      // Transformer требует поток с Looper — запускаем на главном.
      Handler(Looper.getMainLooper()).post {
        try {
          val items = imagePaths.map { raw ->
            val mediaItem = MediaItem.Builder()
              .setUri(Uri.fromFile(File(stripScheme(raw))))
              .setImageDurationMs(durationMs)
              .build()
            EditedMediaItem.Builder(mediaItem)
              .setFrameRate(30)
              .build()
          }
          val composition = Composition.Builder(EditedMediaItemSequence(items)).build()
          val transformer = Transformer.Builder(context)
            .addListener(object : Transformer.Listener {
              override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                promise.resolve(out)
              }

              override fun onError(
                composition: Composition,
                exportResult: ExportResult,
                exportException: ExportException
              ) {
                promise.reject("E_ENCODE", exportException.message ?: "Export failed", exportException)
              }
            })
            .build()
          transformer.start(composition, out)
        } catch (e: Exception) {
          promise.reject("E_ENCODE", e.message ?: "Export failed", e)
        }
      }
    }

    // Накладывает музыку на готовый ролик: зацикленная аудио-секвенция
    // автоматически обрезается Transformer'ом по длительности видео.
    AsyncFunction("mux") { videoPath: String, audioPath: String, outputPath: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("E_MUX", "Application context is not available", null)
        return@AsyncFunction
      }

      val out = stripScheme(outputPath)
      File(out).delete()

      // Transformer требует поток с Looper — запускаем на главном.
      Handler(Looper.getMainLooper()).post {
        try {
          val videoItem = EditedMediaItem.Builder(
            MediaItem.fromUri(Uri.fromFile(File(stripScheme(videoPath))))
          ).build()
          val audioItem = EditedMediaItem.Builder(
            MediaItem.fromUri(Uri.fromFile(File(stripScheme(audioPath))))
          ).build()
          val composition = Composition.Builder(
            EditedMediaItemSequence(listOf(videoItem)),
            EditedMediaItemSequence(listOf(audioItem), /* isLooping = */ true)
          ).build()
          val transformer = Transformer.Builder(context)
            .addListener(object : Transformer.Listener {
              override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                promise.resolve(out)
              }

              override fun onError(
                composition: Composition,
                exportResult: ExportResult,
                exportException: ExportException
              ) {
                promise.reject("E_MUX", exportException.message ?: "Export failed", exportException)
              }
            })
            .build()
          transformer.start(composition, out)
        } catch (e: Exception) {
          promise.reject("E_MUX", e.message ?: "Export failed", e)
        }
      }
    }
  }

  private fun stripScheme(path: String): String =
    if (path.startsWith("file://")) path.substring(7) else path
}
