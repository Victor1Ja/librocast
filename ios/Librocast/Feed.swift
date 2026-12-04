import Foundation

struct Episode: Identifiable, Equatable {
    let id: String
    /// The server's episode id; feeds write guids as "librocast-<id>".
    var serverID: String? {
        id.hasPrefix("librocast-") ? String(id.dropFirst("librocast-".count)) : nil
    }
    let title: String
    let audioURL: URL
    let durationSeconds: Double?
}

struct Show: Identifiable {
    let feedURL: URL
    let title: String
    let author: String?
    let artworkURL: URL?
    let episodes: [Episode]

    var id: String { feedURL.absoluteString }
}

enum FeedError: LocalizedError {
    case http(Int)
    case unreadable

    var errorDescription: String? {
        switch self {
        case .http(401): return "Usuario o contraseña incorrectos."
        case .http(let code): return "El servidor respondió \(code)."
        case .unreadable: return "El feed no se pudo leer."
        }
    }
}

/// Reads a librocast private feed with the device's Basic-auth credentials (ADR 0003).
enum FeedClient {
    static func basicAuth(username: String, password: String) -> String {
        "Basic " + Data("\(username):\(password)".utf8).base64EncodedString()
    }

    static func load(url: URL, username: String, password: String) async throws -> Show {
        var request = URLRequest(url: url)
        request.setValue(basicAuth(username: username, password: password), forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await URLSession.shared.data(for: request)
        if let http = response as? HTTPURLResponse, http.statusCode != 200 {
            throw FeedError.http(http.statusCode)
        }
        guard let show = FeedParser.parse(data, from: url) else { throw FeedError.unreadable }
        return show
    }

    /// Covers sit behind the same credentials as the feed.
    static func artwork(url: URL, username: String, password: String) async -> Data? {
        var request = URLRequest(url: url)
        request.setValue(basicAuth(username: username, password: password), forHTTPHeaderField: "Authorization")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return data
    }
}

/// Minimal RSS 2.0 + iTunes reader for the tags librocast's feed writes.
final class FeedParser: NSObject, XMLParserDelegate {
    private var showTitle = ""
    private var author: String?
    private var artwork: URL?
    private var episodes: [Episode] = []

    private var inItem = false
    private var text = ""
    private var itemTitle = ""
    private var itemGuid = ""
    private var itemURL: URL?
    private var itemDuration: Double?

    static func parse(_ data: Data, from url: URL) -> Show? {
        let delegate = FeedParser()
        let parser = XMLParser(data: data)
        parser.delegate = delegate
        guard parser.parse() else { return nil }
        return Show(feedURL: url, title: delegate.showTitle, author: delegate.author, artworkURL: delegate.artwork, episodes: delegate.episodes)
    }

    func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
        text = ""
        switch name {
        case "item":
            inItem = true
            itemTitle = ""; itemGuid = ""; itemURL = nil; itemDuration = nil
        case "enclosure" where inItem:
            itemURL = attributes["url"].flatMap(URL.init(string:))
        case "itunes:image" where !inItem:
            artwork = attributes["href"].flatMap(URL.init(string:))
        default:
            break
        }
    }

    func parser(_ parser: XMLParser, foundCharacters string: String) {
        text += string
    }

    func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        switch name {
        case "title":
            if inItem { itemTitle = value } else if showTitle.isEmpty { showTitle = value }
        case "itunes:author" where !inItem:
            author = value
        case "guid" where inItem:
            itemGuid = value
        case "itunes:duration" where inItem:
            itemDuration = Self.seconds(value)
        case "item":
            inItem = false
            if let url = itemURL {
                episodes.append(Episode(id: itemGuid.isEmpty ? url.absoluteString : itemGuid, title: itemTitle, audioURL: url, durationSeconds: itemDuration))
            }
        default:
            break
        }
    }

    /// "HH:MM:SS", "MM:SS" or plain seconds.
    static func seconds(_ value: String) -> Double? {
        let parts = value.split(separator: ":").compactMap { Double($0) }
        guard !parts.isEmpty else { return nil }
        return parts.reduce(0) { $0 * 60 + $1 }
    }
}

/// One book as listed by the server's /api/library.
struct LibraryEntry: Decodable {
    let feedUrl: URL
}

enum LibraryClient {
    /// The server origin, so either the server address or any feed URL works in Settings.
    static func origin(of url: URL) -> URL? {
        var parts = URLComponents()
        parts.scheme = url.scheme
        parts.host = url.host
        parts.port = url.port
        return parts.url
    }

    /// Feeds of every book the device can read, newest first; nil when the server predates /api/library.
    static func feeds(server: URL, username: String, password: String) async throws -> [URL]? {
        var request = URLRequest(url: server.appending(path: "api/library"))
        request.setValue(FeedClient.basicAuth(username: username, password: password), forHTTPHeaderField: "Authorization")
        request.cachePolicy = .reloadIgnoringLocalCacheData
        let (data, response) = try await URLSession.shared.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 404 { return nil }
        guard status == 200 else { throw FeedError.http(status) }
        struct Body: Decodable { let books: [LibraryEntry] }
        return try JSONDecoder().decode(Body.self, from: data).books.map(\.feedUrl)
    }
}
