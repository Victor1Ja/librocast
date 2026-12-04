import CoreImage
import SwiftUI

/// Every book the device credential can read, with covers and their wash colours.
@MainActor
final class Library: ObservableObject {
    @Published private(set) var shows: [Show] = []
    @Published private(set) var covers: [String: UIImage] = [:]
    @Published private(set) var error: String?
    @Published private(set) var loaded = false
    private var tints: [String: Color] = [:]

    func load(_ credentials: Credentials) async {
        guard credentials.isComplete, let server = credentials.server,
              let entered = URL(string: credentials.serverURL.trimmingCharacters(in: .whitespaces)) else { return }
        let user = credentials.username, pass = credentials.password
        do {
            // A server without /api/library still works with a single feed URL saved by older builds.
            let feeds = try await LibraryClient.feeds(server: server, username: user, password: pass)
                ?? (entered.path.hasSuffix(".xml") ? [entered] : [])
            let loadedShows = try await withThrowingTaskGroup(of: (Int, Show).self) { group in
                for (i, url) in feeds.enumerated() {
                    group.addTask { (i, try await FeedClient.load(url: url, username: user, password: pass)) }
                }
                var found: [(Int, Show)] = []
                for try await item in group { found.append(item) }
                return found.sorted { $0.0 < $1.0 }.map(\.1)
            }
            shows = loadedShows
            error = nil
            for show in loadedShows where covers[show.id] == nil {
                if let art = show.artworkURL,
                   let data = await FeedClient.artwork(url: art, username: user, password: pass),
                   let image = UIImage(data: data) {
                    covers[show.id] = image
                }
            }
        } catch {
            self.error = error.localizedDescription
        }
        loaded = true
    }

    func show(id: String) -> Show? { shows.first { $0.id == id } }

    func tint(for show: Show) -> Color {
        if let cached = tints[show.id] { return cached }
        guard let cover = covers[show.id] else { return Color(white: 0.3) }
        let color = cover.washColor ?? Color(white: 0.3)
        tints[show.id] = color
        return color
    }

    func track(_ episode: Episode, in show: Show) -> Track {
        Track(episode: episode, showTitle: show.title, cover: covers[show.id], tint: tint(for: show))
    }

    func tracks(of show: Show) -> [Track] { show.episodes.map { track($0, in: show) } }

    /// Episode ids resolved against the loaded books; ids of removed episodes drop out.
    func tracks(ids: [String]) -> [Track] {
        var byID: [String: Track] = [:]
        for show in shows { for episode in show.episodes { byID[episode.id] = track(episode, in: show) } }
        return ids.compactMap { byID[$0] }
    }

    /// Started but unfinished episodes across all books, most recently played first.
    var inProgress: [Track] {
        shows.flatMap { show in
            show.episodes.filter { Progress.position(for: $0.id) > 5 && !Progress.isFinished($0) }
                .map { track($0, in: show) }
        }
        .sorted { Progress.lastPlayed($0.episode.id) > Progress.lastPlayed($1.episode.id) }
    }
}

/// Episodes the listener marked with a heart, newest first; synced with the server.
final class Likes: ObservableObject {
    @Published private(set) var ids: [String]
    /// Tells the server; set by the app once signed in.
    var onChange: ((String, Bool) -> Void)?

    init() { ids = UserDefaults.standard.stringArray(forKey: "likes") ?? [] }

    func contains(_ id: String) -> Bool { ids.contains(id) }

    func toggle(_ id: String) {
        let liked: Bool
        if let i = ids.firstIndex(of: id) { ids.remove(at: i); liked = false } else { ids.insert(id, at: 0); liked = true }
        UserDefaults.standard.set(ids, forKey: "likes")
        onChange?(id, liked)
    }

    func replace(with server: [String]) {
        ids = server
        UserDefaults.standard.set(ids, forKey: "likes")
    }
}

extension UIImage {
    /// The average colour, lifted so black-and-white covers still give a visible wash.
    var washColor: Color? {
        guard let input = CIImage(image: self),
              let output = CIFilter(name: "CIAreaAverage", parameters: [
                  kCIInputImageKey: input,
                  kCIInputExtentKey: CIVector(cgRect: input.extent),
              ])?.outputImage else { return nil }
        var px = [UInt8](repeating: 0, count: 4)
        CIContext(options: [.workingColorSpace: NSNull()])
            .render(output, toBitmap: &px, rowBytes: 4, bounds: CGRect(x: 0, y: 0, width: 1, height: 1), format: .RGBA8, colorSpace: nil)
        var hue: CGFloat = 0, sat: CGFloat = 0, bri: CGFloat = 0, alpha: CGFloat = 0
        UIColor(red: CGFloat(px[0]) / 255, green: CGFloat(px[1]) / 255, blue: CGFloat(px[2]) / 255, alpha: 1)
            .getHue(&hue, saturation: &sat, brightness: &bri, alpha: &alpha)
        return Color(hue: hue, saturation: min(sat * 1.3, 0.8), brightness: max(min(bri, 0.55), 0.32))
    }
}
