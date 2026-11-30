import UIKit
import UniformTypeIdentifiers

// What another app hands the share sheet, made ready to send (share-sheet.md).
// Photos go as the chat sends them (lib/attach.ts): JPEG, 2,048 px on the long
// side, so an agent can see them. Videos and documents go as they are, if the
// chat takes them (`ACCEPTED` in apps/engine/src/files.ts). Links and text join
// the comment.

struct SharedFile: Identifiable {
  let id = UUID()
  let name: String
  let mediaType: String
  /** A photo's bytes, small enough to hold. */
  let data: Data?
  /** A video's or a document's copy in the App Group, read in pieces while the body is written. */
  let file: URL?
  let size: Int
  let width: Int?
  let height: Int?
  let thumbnail: UIImage?
}

struct SharedContent {
  var files: [SharedFile] = []
  var texts: [String] = []
  /** Items the chat doesn't take, left out. */
  var skipped = 0
}

enum SharedItems {
  static let photoLongSide: CGFloat = 2048
  static let photoQuality: CGFloat = 0.8
  static let maxFiles = 10
  static let maxBytes = 25 * 1024 * 1024

  /** The same list as the engine's. */
  private static let accepted = try! NSRegularExpression(
    pattern: "^(image/(jpeg|png|webp|heic|gif)|application/(pdf|zip|msword|vnd\\.ms-excel|vnd\\.ms-powerpoint|vnd\\.openxmlformats-officedocument\\.[a-z.]+|vnd\\.oasis\\.opendocument\\.[a-z.]+)|text/(plain|csv)|video/(mp4|quicktime))$"
  )

  static func accepts(_ mediaType: String) -> Bool {
    accepted.firstMatch(in: mediaType, range: NSRange(mediaType.startIndex..., in: mediaType)) != nil
  }

  static func load(from context: NSExtensionContext?) async -> SharedContent {
    var content = SharedContent()
    let providers = (context?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
    for (n, provider) in providers.enumerated() {
      if let file = await fileOf(provider, n: n) {
        if content.files.count < maxFiles { content.files.append(file) } else { content.skipped += 1 }
      } else if let text = await textOf(provider) {
        if !content.texts.contains(text) { content.texts.append(text) }
      } else {
        content.skipped += 1
      }
    }
    return content
  }

  private static func stamp() -> String {
    let f = DateFormatter()
    f.dateFormat = "yyyyMMddHHmmss"
    return f.string(from: Date())
  }

  private static func fileOf(_ provider: NSItemProvider, n: Int) async -> SharedFile? {
    if provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
      return await photoOf(provider, n: n)
    }
    // A link or text is not a file, even when it also conforms to public.data.
    if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) && !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) { return nil }
    if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) && !provider.hasItemConformingToTypeIdentifier(UTType.fileURL.identifier) { return nil }
    guard let type = provider.registeredTypeIdentifiers.compactMap({ UTType($0) }).first(where: { $0.conforms(to: .data) || $0.conforms(to: .movie) }),
          let mediaType = type.preferredMIMEType, accepts(mediaType) else { return nil }
    return await copyOf(provider, type: type, mediaType: mediaType)
  }

  private static func photoOf(_ provider: NSItemProvider, n: Int) async -> SharedFile? {
    var image: UIImage?
    if let data = try? await loadData(provider, type: UTType.image.identifier) { image = UIImage(data: data) }
    if image == nil { image = await loadImage(provider) }
    guard let original = image else { return nil }
    let longSide = max(original.size.width, original.size.height)
    let scale = longSide > photoLongSide ? photoLongSide / longSide : 1
    let target = CGSize(width: (original.size.width * scale).rounded(), height: (original.size.height * scale).rounded())
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let drawn = UIGraphicsImageRenderer(size: target, format: format).image { _ in original.draw(in: CGRect(origin: .zero, size: target)) }
    guard let jpeg = drawn.jpegData(compressionQuality: photoQuality) else { return nil }
    let thumb = drawn.preparingThumbnail(of: CGSize(width: 160, height: 160 * target.height / max(target.width, 1)))
    return SharedFile(
      name: "foto-\(stamp())\(n > 0 ? "-\(n + 1)" : "").jpg", mediaType: "image/jpeg", data: jpeg, file: nil, size: jpeg.count,
      width: Int(target.width), height: Int(target.height), thumbnail: thumb
    )
  }

  private static func copyOf(_ provider: NSItemProvider, type: UTType, mediaType: String) async -> SharedFile? {
    guard let folder = ShareGroup.uploadsFolder() else { return nil }
    return await withCheckedContinuation { done in
      provider.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
        // The URL lives only inside this block: copy it out first.
        guard let url else { return done.resume(returning: nil) }
        let name = (provider.suggestedName.map { $0 + (url.pathExtension.isEmpty ? "" : ".\(url.pathExtension)") }) ?? url.lastPathComponent
        let copy = folder.appendingPathComponent("\(UUID().uuidString)-\(url.lastPathComponent)")
        do {
          try FileManager.default.copyItem(at: url, to: copy)
          let size = (try? FileManager.default.attributesOfItem(atPath: copy.path)[.size] as? Int) ?? 0
          done.resume(returning: SharedFile(name: name, mediaType: mediaType, data: nil, file: copy, size: size, width: nil, height: nil, thumbnail: nil))
        } catch {
          done.resume(returning: nil)
        }
      }
    }
  }

  private static func textOf(_ provider: NSItemProvider) async -> String? {
    if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
       let url = try? await loadItem(provider, type: UTType.url.identifier) as? URL, !url.isFileURL {
      return url.absoluteString
    }
    if provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
       let text = try? await loadItem(provider, type: UTType.plainText.identifier) as? String {
      let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
      return trimmed.isEmpty ? nil : trimmed
    }
    return nil
  }

  private static func loadData(_ provider: NSItemProvider, type: String) async throws -> Data {
    try await withCheckedThrowingContinuation { done in
      provider.loadDataRepresentation(forTypeIdentifier: type) { data, error in
        if let data { done.resume(returning: data) } else { done.resume(throwing: error ?? CocoaError(.fileReadUnknown)) }
      }
    }
  }

  private static func loadImage(_ provider: NSItemProvider) async -> UIImage? {
    guard provider.canLoadObject(ofClass: UIImage.self) else { return nil }
    return await withCheckedContinuation { done in
      provider.loadObject(ofClass: UIImage.self) { object, _ in done.resume(returning: object as? UIImage) }
    }
  }

  private static func loadItem(_ provider: NSItemProvider, type: String) async throws -> NSSecureCoding? {
    try await withCheckedThrowingContinuation { done in
      provider.loadItem(forTypeIdentifier: type, options: nil) { item, error in
        if let error { done.resume(throwing: error) } else { done.resume(returning: item) }
      }
    }
  }
}
