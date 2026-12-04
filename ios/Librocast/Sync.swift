import Foundation
import UIKit

/// Keeps listening progress and likes in step with the server. Events wait on the phone until
/// they are sent, so listening offline still counts.
@MainActor
final class Sync: ObservableObject {
    private struct PendingEvent: Codable {
        let id: String
        let episodeId: String
        let kind: String
        let position: Double
        let at: String
    }

    private struct PendingLike: Codable {
        let episodeId: String
        let liked: Bool
    }

    /// Set once the app has its credentials; nothing is sent before that.
    var credentials: Credentials?
    private var events: [PendingEvent]
    private var likeOps: [PendingLike]
    private var flushing = false
    private static let iso = ISO8601DateFormatter()

    init() {
        let defaults = UserDefaults.standard
        events = (defaults.data(forKey: "sync.events")).flatMap { try? JSONDecoder().decode([PendingEvent].self, from: $0) } ?? []
        likeOps = (defaults.data(forKey: "sync.likes")).flatMap { try? JSONDecoder().decode([PendingLike].self, from: $0) } ?? []
    }

    func record(_ episode: Episode, kind: String, position: Double) {
        guard let serverID = episode.serverID else { return }
        events.append(PendingEvent(id: UUID().uuidString, episodeId: serverID, kind: kind, position: position, at: Self.iso.string(from: .now)))
        // A long offline stretch should not grow without bound; the newest events matter most.
        if events.count > 2000 { events.removeFirst(events.count - 2000) }
        save()
        if kind != "progress" { Task { await flush() } }
    }

    func like(_ appEpisodeID: String, _ liked: Bool) {
        guard appEpisodeID.hasPrefix("librocast-") else { return }
        likeOps.append(PendingLike(episodeId: String(appEpisodeID.dropFirst("librocast-".count)), liked: liked))
        save()
        Task { await flush() }
    }

    /// Likes made before the server kept them are sent once, so they are not lost on the first sync.
    func adoptLocalLikes(_ ids: [String]) {
        guard !UserDefaults.standard.bool(forKey: "sync.likesAdopted") else { return }
        for id in ids.reversed() { like(id, true) }
        UserDefaults.standard.set(true, forKey: "sync.likesAdopted")
    }

    func flush() async {
        guard !flushing, let credentials, credentials.isComplete, let server = credentials.server else { return }
        flushing = true
        defer { flushing = false }
        while !events.isEmpty {
            let batch = Array(events.prefix(200))
            let body: [String: Any] = [
                "device": UIDevice.current.name,
                "events": batch.map { ["id": $0.id, "episodeId": $0.episodeId, "kind": $0.kind, "position": $0.position, "at": $0.at] },
            ]
            guard await send("POST", server.appending(path: "api/app/events"), body) else { return }
            events.removeFirst(batch.count)
            save()
        }
        while let op = likeOps.first {
            guard await send("PUT", server.appending(path: "api/app/likes"), ["episodeId": op.episodeId, "liked": op.liked]) else { return }
            likeOps.removeFirst()
            save()
        }
    }

    /// Server bookmarks and likes, after sending what is pending so the server has the latest.
    func pull(into likes: Likes) async {
        await flush()
        guard let credentials, credentials.isComplete, let server = credentials.server else { return }
        var request = URLRequest(url: server.appending(path: "api/app/state"))
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return }
        struct State: Decodable {
            struct Item: Decodable { let episodeId: String; let position: Double; let completed: Bool; let updatedAt: String }
            let progress: [Item]
            let likes: [String]
        }
        guard let state = try? JSONDecoder().decode(State.self, from: data) else { return }
        let parse = ISO8601DateFormatter()
        parse.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        for item in state.progress {
            let updated = parse.date(from: item.updatedAt) ?? Self.iso.date(from: item.updatedAt) ?? .distantPast
            Progress.merge(position: item.position, completed: item.completed, updatedAt: updated, for: "librocast-\(item.episodeId)")
        }
        // Likes still waiting to be sent win over the server's list.
        guard likeOps.isEmpty else { return }
        likes.replace(with: state.likes.map { "librocast-\($0)" })
    }

    private func send(_ method: String, _ url: URL, _ body: [String: Any]) async -> Bool {
        guard let credentials else { return false }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(FeedClient.basicAuth(username: credentials.username, password: credentials.password), forHTTPHeaderField: "Authorization")
        request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        guard let (_, response) = try? await URLSession.shared.data(for: request) else { return false }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        // A 400/404 will never succeed (an episode deleted on the server); drop it rather than retry forever.
        return (200..<300).contains(status) || status == 400 || status == 404
    }

    private func save() {
        let defaults = UserDefaults.standard
        defaults.set(try? JSONEncoder().encode(events), forKey: "sync.events")
        defaults.set(try? JSONEncoder().encode(likeOps), forKey: "sync.likes")
    }
}
