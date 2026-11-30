import Foundation
import Security

// What the app tells the extension, and the person's session (share-sheet.md).
// The app writes `ShareConfig` to the App Group's defaults whenever it opens
// signed in (lib/share/ShareTargetsSync.tsx) and keeps its Supabase session in
// the keychain shared through the App Group (lib/auth/sessionStorage.ts). Here
// the session is read, refreshed when it is about to expire, and written back
// in the same place, where supabase-js reads it on its next use.

struct ShareTarget: Decodable, Hashable, Identifiable {
  let orgId: String
  let orgName: String
  let kind: String
  let agentId: String
  let agentName: String
  var id: String { orgId }
}

struct ShareConfig: Decodable {
  let supabaseUrl: String
  let supabaseAnonKey: String
  let engineUrl: String
  let sessionKey: String
  let keychainService: String
  let targets: [ShareTarget]
}

enum ShareFailure: Error {
  /** Never signed in on this phone since the update, or signed out. */
  case signedOut
  case network
}

enum ShareGroup {
  /** `group.<app's bundle id>`: the extension's bundle id is the app's plus `.share`. */
  static var identifier: String {
    let mine = Bundle.main.bundleIdentifier ?? ""
    let app = mine.hasSuffix(".share") ? String(mine.dropLast(".share".count)) : mine
    return "group.\(app)"
  }

  static func config() -> ShareConfig? {
    guard let raw = UserDefaults(suiteName: identifier)?.string(forKey: "share"), let data = raw.data(using: .utf8) else { return nil }
    return try? JSONDecoder().decode(ShareConfig.self, from: data)
  }

  /** Where the extension writes an upload's body, which the system reads after the sheet closes. */
  static func uploadsFolder() -> URL? {
    guard let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: identifier) else { return nil }
    let folder = container.appendingPathComponent("Library/Caches/shares", isDirectory: true)
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    return folder
  }
}

struct SharedSession {
  let config: ShareConfig

  private func query() -> [String: Any] {
    // As expo-secure-store files it: generic password, the service, the key as account and generic attribute.
    let key = Data(config.sessionKey.utf8)
    return [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: config.keychainService,
      kSecAttrGeneric as String: key,
      kSecAttrAccount as String: key,
      kSecAttrAccessGroup as String: ShareGroup.identifier,
    ]
  }

  private func read() -> [String: Any]? {
    var q = query()
    q[kSecReturnData as String] = true
    q[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
  }

  private func write(_ session: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: session) else { return }
    SecItemUpdate(query() as CFDictionary, [kSecValueData as String: data] as CFDictionary)
  }

  /** A valid access token, refreshing the session first when it expires within two minutes. */
  func accessToken() async throws -> String {
    guard let session = read(), let token = session["access_token"] as? String, let refresh = session["refresh_token"] as? String else {
      throw ShareFailure.signedOut
    }
    let expiresAt = (session["expires_at"] as? NSNumber)?.doubleValue ?? 0
    if expiresAt - Date().timeIntervalSince1970 > 120 { return token }

    guard let url = URL(string: "\(config.supabaseUrl)/auth/v1/token?grant_type=refresh_token") else { throw ShareFailure.network }
    var request = URLRequest(url: url)
    request.httpMethod = "POST"
    request.setValue(config.supabaseAnonKey, forHTTPHeaderField: "apikey")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try JSONSerialization.data(withJSONObject: ["refresh_token": refresh])
    let (data, response): (Data, URLResponse)
    do {
      (data, response) = try await URLSession.shared.data(for: request)
    } catch {
      throw ShareFailure.network
    }
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    // A refresh token Supabase no longer honours: only signing in again in the app mends it.
    if (400..<500).contains(status) { throw ShareFailure.signedOut }
    guard status == 200, var fresh = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any], let newToken = fresh["access_token"] as? String else {
      throw ShareFailure.network
    }
    if fresh["expires_at"] == nil, let expiresIn = (fresh["expires_in"] as? NSNumber)?.doubleValue {
      fresh["expires_at"] = Int(Date().timeIntervalSince1970 + expiresIn)
    }
    write(fresh)
    return newToken
  }
}
