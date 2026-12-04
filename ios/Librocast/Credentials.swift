import Foundation
import Security
import UIKit

/// The server and this phone's device credential. The account password is only sent once, to
/// sign in; the server answers with a device credential that lives in the Keychain.
@MainActor
final class Credentials: ObservableObject {
    @Published var serverURL: String
    @Published private(set) var username: String
    @Published private(set) var password: String

    /// Set at build time from Config/Local.xcconfig, so a personal build is already pointed at its server.
    static let bundledServer = (Bundle.main.object(forInfoDictionaryKey: "LibrocastServerURL") as? String ?? "")
        .trimmingCharacters(in: .whitespaces)

    private static let service = "librocast.feed"

    init() {
        let defaults = UserDefaults.standard
        // Older builds saved a book feed URL; it still points at the same server.
        serverURL = defaults.string(forKey: "serverURL") ?? defaults.string(forKey: "feedURL") ?? Self.bundledServer
        username = defaults.string(forKey: "username") ?? ""
        password = Self.readPassword() ?? ""
    }

    var server: URL? {
        URL(string: serverURL.trimmingCharacters(in: .whitespaces)).flatMap(LibraryClient.origin)
    }

    var isComplete: Bool {
        server?.scheme?.hasPrefix("http") == true && !username.isEmpty && !password.isEmpty
    }

    func signIn(account: String, accountPassword: String) async throws {
        guard let server else { throw SignInError("Escribe la dirección de tu servidor de librocast.") }
        var request = URLRequest(url: server.appending(path: "api/app/sign-in"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode([
            "username": account, "password": accountPassword, "device": UIDevice.current.name,
        ])
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        struct Answer: Decodable { let username: String?; let secret: String?; let error: String? }
        let answer = try? JSONDecoder().decode(Answer.self, from: data)
        guard status == 201, let user = answer?.username, let secret = answer?.secret else {
            throw SignInError(answer?.error ?? "No se pudo iniciar sesión (código \(status)).")
        }
        username = user
        password = secret
        UserDefaults.standard.set(serverURL.trimmingCharacters(in: .whitespaces), forKey: "serverURL")
        UserDefaults.standard.set(user, forKey: "username")
        Self.writePassword(secret)
    }

    /// Forgets the device credential here; revoke it in the web Settings to cut it off server-side.
    func signOut() {
        username = ""
        password = ""
        UserDefaults.standard.removeObject(forKey: "username")
        SecItemDelete(Self.query() as CFDictionary)
    }

    private static func query() -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
    }

    private static func readPassword() -> String? {
        var q = query()
        q[kSecReturnData as String] = true
        var item: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &item) == errSecSuccess, let data = item as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private static func writePassword(_ password: String) {
        SecItemDelete(query() as CFDictionary)
        var q = query()
        q[kSecValueData as String] = Data(password.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(q as CFDictionary, nil)
    }
}

struct SignInError: LocalizedError {
    let errorDescription: String?
    init(_ message: String) { errorDescription = message }
}
