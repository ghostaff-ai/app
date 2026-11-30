import SwiftUI
import UIKit

// The share sheet's screen (share-sheet.md): what is being shared, a comment,
// the space (Personal first), «Enviar». It says «Enviando…» while the bytes go
// up, «Enviado a Dirección» and closes.

@MainActor
final class ShareModel: ObservableObject {
  enum Phase: Equatable {
    case loading
    case ready
    case sending(Double)
    case sent
    /** Nothing to send, or the app isn't signed in: a message and «Cerrar». */
    case blocked(String)
  }

  @Published var phase: Phase = .loading
  @Published var content = SharedContent()
  @Published var comment = ""
  @Published var target: ShareTarget?
  @Published var error: String?
  private(set) var targets: [ShareTarget] = []
  private var config: ShareConfig?
  private var upload: ShareUpload?
  weak var context: NSExtensionContext?

  var totalBytes: Int { content.files.reduce(0) { $0 + $1.size } }
  var tooLarge: Bool { totalBytes > SharedItems.maxBytes }
  var canSend: Bool { phase == .ready && target != nil && !tooLarge && (!content.files.isEmpty || !message.isEmpty) }

  /** The comment first, then the links and text that came with the share. */
  var message: String {
    ([comment.trimmingCharacters(in: .whitespacesAndNewlines)] + content.texts).filter { !$0.isEmpty }.joined(separator: "\n")
  }

  func start() async {
    removeOldUploads()
    guard let config = ShareGroup.config(), !config.targets.isEmpty else {
      phase = .blocked("Abre Ghostaff e inicia sesión para compartir.")
      return
    }
    self.config = config
    targets = config.targets
    target = config.targets.first
    content = await SharedItems.load(from: context)
    if content.files.isEmpty && content.texts.isEmpty {
      phase = .blocked("Ghostaff no puede recibir esto todavía.")
      return
    }
    phase = .ready
  }

  func send() {
    guard canSend, let config, let target else { return }
    error = nil
    phase = .sending(0)
    let text = message
    let files = content.files
    Task {
      do {
        let token = try await SharedSession(config: config).accessToken()
        let upload = ShareUpload(
          onProgress: { [weak self] p in Task { @MainActor in self?.progress(p) } },
          onOutcome: { [weak self] o in Task { @MainActor in self?.finish(o) } }
        )
        self.upload = upload
        try upload.start(config: config, target: target, token: token, text: text, files: files)
      } catch ShareFailure.signedOut {
        phase = .blocked("Abre Ghostaff e inicia sesión para compartir.")
      } catch {
        fail("No se ha podido enviar. Comprueba la conexión y prueba otra vez.")
      }
    }
  }

  private func progress(_ p: Double) {
    if case .sending = phase { phase = .sending(p) }
  }

  private func finish(_ outcome: UploadOutcome) {
    switch outcome {
    case .sent:
      phase = .sent
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) { [weak self] in self?.close() }
    case .refused(let status):
      switch status {
      case 401: phase = .blocked("Abre Ghostaff e inicia sesión para compartir.")
      case 403, 404: fail("Ya no puedes escribir a \(target?.agentName ?? "Dirección") en este espacio. Abre Ghostaff para ponerlo al día.")
      case 413: fail("Es demasiado grande: hasta 25 MB y 10 archivos.")
      case 415: fail("Ghostaff no acepta este tipo de archivo.")
      case 429: fail("Has compartido mucho en la última hora. Prueba más tarde.")
      default: fail("No se ha podido enviar. Prueba otra vez.")
      }
    case .failed:
      fail("No se ha podido enviar. Comprueba la conexión y prueba otra vez.")
    }
  }

  private func fail(_ message: String) {
    error = message
    phase = .ready
  }

  func close() {
    context?.completeRequest(returningItems: nil)
  }

  /** Bodies of uploads the system finished after their sheet was gone. */
  private func removeOldUploads() {
    guard let folder = ShareGroup.uploadsFolder(),
          let names = try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: [.contentModificationDateKey]) else { return }
    let dayAgo = Date().addingTimeInterval(-86_400)
    for url in names {
      let modified = (try? url.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
      if modified < dayAgo { try? FileManager.default.removeItem(at: url) }
    }
  }
}

struct ShareView: View {
  @ObservedObject var model: ShareModel

  var body: some View {
    NavigationStack {
      content
        .navigationTitle("Compartir")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
          ToolbarItem(placement: .cancellationAction) {
            Button("Cancelar") { model.close() }.disabled(model.phase == .sent)
          }
          ToolbarItem(placement: .confirmationAction) {
            if case .blocked = model.phase {
              EmptyView()
            } else {
              Button("Enviar") { model.send() }.bold().disabled(!model.canSend)
            }
          }
        }
    }
  }

  @ViewBuilder private var content: some View {
    switch model.phase {
    case .loading:
      ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
    case .blocked(let message):
      VStack(spacing: 16) {
        Text(message).multilineTextAlignment(.center).foregroundStyle(.secondary)
        Button("Cerrar") { model.close() }
      }
      .padding(24)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    case .sent:
      VStack(spacing: 12) {
        Image(systemName: "checkmark.circle.fill").font(.system(size: 44)).foregroundStyle(.green)
        Text("Enviado a \(model.target?.agentName ?? "Dirección")").font(.headline)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
    case .ready, .sending:
      form
    }
  }

  private var sending: Bool {
    if case .sending = model.phase { return true }
    return false
  }

  private var form: some View {
    Form {
      if !model.content.files.isEmpty {
        Section {
          ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
              ForEach(model.content.files) { file in FileTile(file: file) }
            }
            .padding(.vertical, 4)
          }
        }
      }
      if !model.content.texts.isEmpty {
        Section {
          ForEach(model.content.texts, id: \.self) { text in
            Text(text).font(.footnote).foregroundStyle(.secondary).lineLimit(3)
          }
        }
      }
      Section {
        TextField("Añade un comentario", text: $model.comment, axis: .vertical).lineLimit(1...5)
      }
      Section {
        Picker("Enviar a", selection: $model.target) {
          ForEach(model.targets) { t in
            Text("\(t.agentName) · \(t.orgName)").tag(Optional(t))
          }
        }
      } footer: {
        footer
      }
    }
    .disabled(sending)
  }

  @ViewBuilder private var footer: some View {
    if case .sending(let p) = model.phase {
      HStack(spacing: 8) {
        ProgressView(value: p)
        Text("Enviando…")
      }
    } else if let error = model.error {
      Text(error).foregroundStyle(.red)
    } else if model.tooLarge {
      Text("Es demasiado grande: hasta 25 MB en total.").foregroundStyle(.red)
    } else if model.content.skipped > 0 {
      Text(model.content.skipped == 1 ? "Uno de los elementos no se puede enviar y se queda fuera." : "\(model.content.skipped) elementos no se pueden enviar y se quedan fuera.")
    }
  }
}

private struct FileTile: View {
  let file: SharedFile

  var body: some View {
    Group {
      if let thumb = file.thumbnail {
        Image(uiImage: thumb).resizable().scaledToFill()
      } else {
        VStack(spacing: 4) {
          Image(systemName: file.mediaType.hasPrefix("video/") ? "film" : "doc").font(.title2)
          Text(file.name).font(.caption2).lineLimit(2).multilineTextAlignment(.center)
        }
        .padding(6)
        .foregroundStyle(.secondary)
      }
    }
    .frame(width: 72, height: 72)
    .background(Color(.secondarySystemBackground))
    .clipShape(RoundedRectangle(cornerRadius: 8))
    .accessibilityLabel(file.name)
  }
}

// Found by Info.plist's NSExtensionPrincipalClass, `$(PRODUCT_MODULE_NAME).ShareViewController`.
final class ShareViewController: UIViewController {
  private let model = ShareModel()

  override func viewDidLoad() {
    super.viewDidLoad()
    model.context = extensionContext
    let host = UIHostingController(rootView: ShareView(model: model))
    addChild(host)
    host.view.frame = view.bounds
    host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(host.view)
    host.didMove(toParent: self)
    Task { await model.start() }
  }
}
