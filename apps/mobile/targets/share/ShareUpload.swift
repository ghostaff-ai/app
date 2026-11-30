import Foundation

// Sends a share to the engine (share-sheet.md): one multipart request to
// `POST /agents/:id/shares`. It goes on a background URLSession, so the
// system carries it after the sheet closes until the engine answers, which
// it does once Dirección has replied. The sheet waits only for the bytes.

enum UploadOutcome {
  /** Every byte is up; the rest happens without the sheet. */
  case sent
  case refused(status: Int)
  case failed
}

final class ShareUpload: NSObject, URLSessionTaskDelegate, URLSessionDataDelegate {
  private let onProgress: (Double) -> Void
  private let onOutcome: (UploadOutcome) -> Void
  private var reported = false
  private var body: URL?

  init(onProgress: @escaping (Double) -> Void, onOutcome: @escaping (UploadOutcome) -> Void) {
    self.onProgress = onProgress
    self.onOutcome = onOutcome
  }

  func start(config: ShareConfig, target: ShareTarget, token: String, text: String, files: [SharedFile]) throws {
    guard let folder = ShareGroup.uploadsFolder(), let url = URL(string: "\(config.engineUrl)/agents/\(target.agentId)/shares") else {
      throw ShareFailure.network
    }
    let boundary = "ghostaff-\(UUID().uuidString)"
    let bodyFile = folder.appendingPathComponent("\(UUID().uuidString).body")
    try writeBody(to: bodyFile, boundary: boundary, text: text, files: files)
    body = bodyFile

    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
    request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")

    let configuration = URLSessionConfiguration.background(withIdentifier: "\(Bundle.main.bundleIdentifier ?? "share").upload.\(UUID().uuidString)")
    configuration.sharedContainerIdentifier = ShareGroup.identifier
    // The engine answers after Dirección's reply, which can take a while.
    configuration.timeoutIntervalForRequest = 600
    configuration.sessionSendsLaunchEvents = false
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: .main)
    session.uploadTask(with: request, fromFile: bodyFile).resume()
    // Lets the session go once its task is done; the system keeps the task running meanwhile.
    session.finishTasksAndInvalidate()
  }

  private func writeBody(to url: URL, boundary: String, text: String, files: [SharedFile]) throws {
    FileManager.default.createFile(atPath: url.path, contents: nil)
    let out = try FileHandle(forWritingTo: url)
    defer { try? out.close() }
    func put(_ s: String) { out.write(Data(s.utf8)) }
    func field(_ name: String, _ value: String) {
      put("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n\(value)\r\n")
    }
    if !text.isEmpty { field("text", text) }
    let sizes = files.map { f -> Any in
      if let w = f.width, let h = f.height { return [w, h] }
      return NSNull()
    }
    if let json = try? JSONSerialization.data(withJSONObject: sizes), let s = String(data: json, encoding: .utf8) { field("sizes", s) }
    for f in files {
      let name = f.name.replacingOccurrences(of: "\"", with: "'").replacingOccurrences(of: "\r", with: " ").replacingOccurrences(of: "\n", with: " ")
      put("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(name)\"\r\nContent-Type: \(f.mediaType)\r\n\r\n")
      if let data = f.data {
        out.write(data)
      } else if let file = f.file {
        let input = try FileHandle(forReadingFrom: file)
        defer { try? input.close() }
        while let chunk = try input.read(upToCount: 1024 * 1024), !chunk.isEmpty { out.write(chunk) }
        try? FileManager.default.removeItem(at: file)
      }
      put("\r\n")
    }
    put("--\(boundary)--\r\n")
  }

  private func report(_ outcome: UploadOutcome) {
    guard !reported else { return }
    reported = true
    onOutcome(outcome)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
    guard totalBytesExpectedToSend > 0 else { return }
    onProgress(Double(totalBytesSent) / Double(totalBytesExpectedToSend))
    if totalBytesSent >= totalBytesExpectedToSend { report(.sent) }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    if let body { try? FileManager.default.removeItem(at: body) }
    let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
    if status >= 400 {
      // A refusal that comes before the sheet has closed is said there.
      report(.refused(status: status))
    } else if error != nil {
      report(.failed)
    } else {
      report(.sent)
    }
  }
}
