import Foundation

/// Episodes saved on the phone so they play without a connection.
@MainActor
final class Downloads: NSObject, ObservableObject, URLSessionDownloadDelegate {
    /// Download progress 0…1 for episodes in flight.
    @Published private(set) var progress: [String: Double] = [:]
    @Published private(set) var saved: Set<String> = []
    /// Tells the server, for the listening history.
    var onSaved: ((Episode) -> Void)?

    private lazy var session = URLSession(configuration: .default, delegate: self, delegateQueue: .main)
    private var inFlight: [Int: Episode] = [:]

    private static let folder: URL = {
        let dir = URL.applicationSupportDirectory.appending(path: "Downloads", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        // Re-downloadable, so it should not fill the user's iCloud backup.
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        var url = dir
        try? url.setResourceValues(values)
        return dir
    }()

    override init() {
        super.init()
        let files = (try? FileManager.default.contentsOfDirectory(atPath: Self.folder.path())) ?? []
        saved = Set(files.filter { $0.hasSuffix(".mp3") }.map { String($0.dropLast(4)) })
    }

    private static func file(_ id: String) -> URL {
        // Feed guids can contain characters that are awkward in file names.
        folder.appending(path: id.replacingOccurrences(of: "/", with: "_") + ".mp3")
    }

    func localURL(_ episode: Episode) -> URL? {
        saved.contains(fileID(episode)) ? Self.file(fileID(episode)) : nil
    }

    private func fileID(_ episode: Episode) -> String { episode.id.replacingOccurrences(of: "/", with: "_") }

    func isSaved(_ episode: Episode) -> Bool { saved.contains(fileID(episode)) }

    func download(_ episodes: [Episode]) {
        for episode in episodes where !isSaved(episode) && progress[episode.id] == nil {
            let task = session.downloadTask(with: episode.audioURL)
            inFlight[task.taskIdentifier] = episode
            progress[episode.id] = 0
            task.resume()
        }
    }

    func remove(_ episode: Episode) {
        try? FileManager.default.removeItem(at: Self.file(fileID(episode)))
        saved.remove(fileID(episode))
    }

    func removeAll() {
        for id in saved { try? FileManager.default.removeItem(at: Self.file(id)) }
        saved = []
    }

    var bytesUsed: Int64 {
        saved.reduce(0) { sum, id in
            sum + Int64((try? FileManager.default.attributesOfItem(atPath: Self.file(id).path())[.size] as? Int) ?? 0)
        }
    }

    // MARK: URLSessionDownloadDelegate (delegate queue is main)

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didFinishDownloadingTo location: URL) {
        // The temporary file is gone once this returns, so move it before hopping actors.
        let staging = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString + ".mp3")
        let ok = (downloadTask.response as? HTTPURLResponse)?.statusCode == 200
            && (try? FileManager.default.moveItem(at: location, to: staging)) != nil
        let id = downloadTask.taskIdentifier
        MainActor.assumeIsolated {
            guard let episode = inFlight.removeValue(forKey: id) else { return }
            progress[episode.id] = nil
            guard ok else { return }
            let target = Self.file(fileID(episode))
            try? FileManager.default.removeItem(at: target)
            if (try? FileManager.default.moveItem(at: staging, to: target)) != nil {
                saved.insert(fileID(episode))
                onSaved?(episode)
            }
        }
    }

    nonisolated func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytesWritten: Int64, totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64) {
        let id = downloadTask.taskIdentifier
        let fraction = totalBytesExpectedToWrite > 0 ? Double(totalBytesWritten) / Double(totalBytesExpectedToWrite) : 0
        MainActor.assumeIsolated {
            if let episode = inFlight[id] { progress[episode.id] = fraction }
        }
    }

    nonisolated func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard error != nil else { return }
        let id = task.taskIdentifier
        MainActor.assumeIsolated {
            if let episode = inFlight.removeValue(forKey: id) { progress[episode.id] = nil }
        }
    }
}
