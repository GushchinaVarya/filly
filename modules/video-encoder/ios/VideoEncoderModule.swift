import AVFoundation
import ExpoModulesCore
import UIKit

// Собирает финальный ролик: encode склеивает кадры-картинки в mp4 без звука,
// mux накладывает на готовый mp4 музыкальную дорожку.
public class VideoEncoderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VideoEncoder")

    AsyncFunction("encode") {
      (imagePaths: [String], secondsPerImage: Double, width: Int, height: Int, outputPath: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let path = try VideoEncoderModule.encodeImages(
            imagePaths: imagePaths,
            secondsPerImage: secondsPerImage,
            width: width,
            height: height,
            outputPath: outputPath
          )
          promise.resolve(path)
        } catch {
          promise.reject("E_ENCODE", error.localizedDescription)
        }
      }
    }

    AsyncFunction("mux") {
      (videoPath: String, audioPath: String, outputPath: String, promise: Promise) in
      DispatchQueue.global(qos: .userInitiated).async {
        do {
          let path = try VideoEncoderModule.muxAudio(
            videoPath: videoPath,
            audioPath: audioPath,
            outputPath: outputPath
          )
          promise.resolve(path)
        } catch {
          promise.reject("E_MUX", error.localizedDescription)
        }
      }
    }
  }

  private static func stripScheme(_ path: String) -> String {
    return path.hasPrefix("file://") ? String(path.dropFirst(7)) : path
  }

  private static func error(_ message: String) -> NSError {
    return NSError(
      domain: "VideoEncoder",
      code: 1,
      userInfo: [NSLocalizedDescriptionKey: message]
    )
  }

  private static func encodeImages(
    imagePaths: [String],
    secondsPerImage: Double,
    width: Int,
    height: Int,
    outputPath: String
  ) throws -> String {
    guard !imagePaths.isEmpty else {
      throw error("No images to encode")
    }

    let out = stripScheme(outputPath)
    let outUrl = URL(fileURLWithPath: out)
    try? FileManager.default.removeItem(at: outUrl)

    let writer = try AVAssetWriter(outputURL: outUrl, fileType: .mp4)
    let input = AVAssetWriterInput(
      mediaType: .video,
      outputSettings: [
        AVVideoCodecKey: AVVideoCodecType.h264,
        AVVideoWidthKey: width,
        AVVideoHeightKey: height,
      ]
    )
    input.expectsMediaDataInRealTime = false
    let adaptor = AVAssetWriterInputPixelBufferAdaptor(
      assetWriterInput: input,
      sourcePixelBufferAttributes: [
        kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
        kCVPixelBufferWidthKey as String: width,
        kCVPixelBufferHeightKey as String: height,
      ]
    )
    writer.add(input)

    guard writer.startWriting() else {
      throw error(writer.error?.localizedDescription ?? "Could not start writing")
    }
    writer.startSession(atSourceTime: .zero)

    let timescale: CMTimeScale = 600
    for (index, rawPath) in imagePaths.enumerated() {
      let path = stripScheme(rawPath)
      guard let image = UIImage(contentsOfFile: path), let cgImage = image.cgImage else {
        throw error("Could not read image at \(path)")
      }
      guard
        let buffer = makePixelBuffer(
          from: cgImage,
          width: width,
          height: height,
          pool: adaptor.pixelBufferPool
        )
      else {
        throw error("Could not prepare a video frame")
      }
      while !input.isReadyForMoreMediaData {
        Thread.sleep(forTimeInterval: 0.01)
      }
      let time = CMTime(seconds: Double(index) * secondsPerImage, preferredTimescale: timescale)
      guard adaptor.append(buffer, withPresentationTime: time) else {
        throw error(writer.error?.localizedDescription ?? "Could not append a video frame")
      }
    }

    // endSession продлевает последний кадр до нужной длительности.
    let end = CMTime(
      seconds: Double(imagePaths.count) * secondsPerImage,
      preferredTimescale: timescale
    )
    input.markAsFinished()
    writer.endSession(atSourceTime: end)

    let semaphore = DispatchSemaphore(value: 0)
    writer.finishWriting { semaphore.signal() }
    semaphore.wait()

    guard writer.status == .completed else {
      throw error(writer.error?.localizedDescription ?? "Encoding failed")
    }
    return out
  }

  // Накладывает музыку на готовый ролик: аудио зацикливается и обрезается
  // по длительности видео, обе дорожки копируются без перекодирования.
  private static func muxAudio(
    videoPath: String,
    audioPath: String,
    outputPath: String
  ) throws -> String {
    let videoAsset = AVURLAsset(url: URL(fileURLWithPath: stripScheme(videoPath)))
    let audioAsset = AVURLAsset(url: URL(fileURLWithPath: stripScheme(audioPath)))

    guard let videoTrack = videoAsset.tracks(withMediaType: .video).first else {
      throw error("The video file has no video track")
    }
    guard let audioTrack = audioAsset.tracks(withMediaType: .audio).first else {
      throw error("The audio file has no audio track")
    }

    let composition = AVMutableComposition()
    guard
      let compVideo = composition.addMutableTrack(
        withMediaType: .video,
        preferredTrackID: kCMPersistentTrackID_Invalid
      ),
      let compAudio = composition.addMutableTrack(
        withMediaType: .audio,
        preferredTrackID: kCMPersistentTrackID_Invalid
      )
    else {
      throw error("Could not prepare the composition")
    }

    let videoDuration = videoAsset.duration
    try compVideo.insertTimeRange(
      CMTimeRange(start: .zero, duration: videoDuration),
      of: videoTrack,
      at: .zero
    )
    compVideo.preferredTransform = videoTrack.preferredTransform

    let audioDuration = audioAsset.duration
    guard audioDuration > .zero else {
      throw error("The audio file is empty")
    }
    var cursor = CMTime.zero
    while cursor < videoDuration {
      let remaining = CMTimeSubtract(videoDuration, cursor)
      let chunk = CMTimeMinimum(audioDuration, remaining)
      try compAudio.insertTimeRange(
        CMTimeRange(start: .zero, duration: chunk),
        of: audioTrack,
        at: cursor
      )
      cursor = CMTimeAdd(cursor, chunk)
    }

    let out = stripScheme(outputPath)
    let outUrl = URL(fileURLWithPath: out)
    try? FileManager.default.removeItem(at: outUrl)

    guard
      let export = AVAssetExportSession(
        asset: composition,
        presetName: AVAssetExportPresetPassthrough
      )
    else {
      throw error("Could not create the export session")
    }
    export.outputURL = outUrl
    export.outputFileType = .mp4

    let semaphore = DispatchSemaphore(value: 0)
    export.exportAsynchronously { semaphore.signal() }
    semaphore.wait()

    guard export.status == .completed else {
      throw error(export.error?.localizedDescription ?? "Could not add the music")
    }
    return out
  }

  // Рисует картинку в CVPixelBuffer с заливкой по размеру кадра (aspect fill).
  private static func makePixelBuffer(
    from image: CGImage,
    width: Int,
    height: Int,
    pool: CVPixelBufferPool?
  ) -> CVPixelBuffer? {
    var pixelBuffer: CVPixelBuffer?
    if let pool = pool {
      CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pixelBuffer)
    }
    if pixelBuffer == nil {
      CVPixelBufferCreate(
        nil,
        width,
        height,
        kCVPixelFormatType_32BGRA,
        [kCVPixelBufferCGImageCompatibilityKey as String: true] as CFDictionary,
        &pixelBuffer
      )
    }
    guard let buffer = pixelBuffer else { return nil }

    CVPixelBufferLockBaseAddress(buffer, [])
    defer { CVPixelBufferUnlockBaseAddress(buffer, []) }

    guard
      let context = CGContext(
        data: CVPixelBufferGetBaseAddress(buffer),
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: CVPixelBufferGetBytesPerRow(buffer),
        space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue
          | CGBitmapInfo.byteOrder32Little.rawValue
      )
    else { return nil }

    context.setFillColor(CGColor(red: 0, green: 0, blue: 0, alpha: 1))
    context.fill(CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height)))

    let scale = max(
      CGFloat(width) / CGFloat(image.width),
      CGFloat(height) / CGFloat(image.height)
    )
    let drawWidth = CGFloat(image.width) * scale
    let drawHeight = CGFloat(image.height) * scale
    context.draw(
      image,
      in: CGRect(
        x: (CGFloat(width) - drawWidth) / 2,
        y: (CGFloat(height) - drawHeight) / 2,
        width: drawWidth,
        height: drawHeight
      )
    )
    return buffer
  }
}
